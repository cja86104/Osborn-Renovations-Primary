// The line math has one definition in two places: app/lib/estimate-math.ts (BigInt) and 0035's estimate_line_cost /
// estimate_line_price. This compares them on 5,000 seeded cases in one query, including every kind, zeros, the
// largest inputs and results exactly on a half cent, and checks both sides refuse the same out-of-range lines
// (plan docs/superpowers/plans/2026-12-14-phase-3a-estimating.md Task 3; spec §5.3).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LIMITS, lineCostCents, linePriceCents, type LineKind } from "../../app/lib/estimate-math";
import { sqlState } from "./support/fixtures";
import { startIsolatedDatabase, type IsolatedDatabase } from "./support/postgres";

let started: IsolatedDatabase | undefined;
function database(): IsolatedDatabase {
  if (started === undefined) throw new Error("The throwaway test Postgres did not start; see the beforeAll error.");
  return started;
}

beforeAll(async () => {
  started = await startIsolatedDatabase();
});
afterAll(async () => {
  await started?.stop();
});

/** mulberry32: a small seeded generator, so every run checks the same cases. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Case = { kind: LineKind; qtyMilli: number; unitCostCents: number; markupBps: number };

function generateCases(count: number): Case[] {
  const random = seeded(20261214);
  const int = (max: number) => Math.floor(random() * (max + 1));
  /** Spread over every order of magnitude up to max, not bunched near the top. */
  const spread = (max: number) => Math.min(max, Math.floor(10 ** (random() * Math.log10(max + 1))));
  const cases: Case[] = [
    // Fixed cases: the spec's half cent (12.5 sq ft at $3.89 = $48.625 → $48.63), zeros and the largest inputs.
    { kind: "item", qtyMilli: 12_500, unitCostCents: 389, markupBps: 0 },
    { kind: "item", qtyMilli: 0, unitCostCents: 0, markupBps: 0 },
    { kind: "item", qtyMilli: 0, unitCostCents: LIMITS.unitCostCentsMax, markupBps: LIMITS.markupBpsMax },
    { kind: "item", qtyMilli: LIMITS.qtyMilliMax, unitCostCents: 0, markupBps: LIMITS.markupBpsMax },
    { kind: "item", qtyMilli: LIMITS.qtyMilliMax, unitCostCents: 10, markupBps: 0 },
    { kind: "item", qtyMilli: 100_000, unitCostCents: LIMITS.unitCostCentsMax, markupBps: 0 },
    { kind: "item", qtyMilli: 1_000, unitCostCents: LIMITS.unitCostCentsMax, markupBps: LIMITS.markupBpsMax },
    { kind: "allowance", qtyMilli: 1_000, unitCostCents: LIMITS.unitCostCentsMax, markupBps: LIMITS.markupBpsMax },
    { kind: "credit", qtyMilli: 1_000, unitCostCents: LIMITS.unitCostCentsMax, markupBps: 0 },
    { kind: "credit", qtyMilli: 1_000, unitCostCents: 0, markupBps: 0 },
    { kind: "allowance", qtyMilli: 1_000, unitCostCents: 0, markupBps: 0 },
  ];
  while (cases.length < count) {
    const pick = cases.length % 5;
    if (pick === 0) {
      // Cost exactly on a half cent: 0.5 of a unit at an odd cost.
      const odd = 2 * int(9_999) + 1;
      cases.push({ kind: "item", qtyMilli: 500 * (2 * int(999) + 1), unitCostCents: odd, markupBps: int(LIMITS.markupBpsMax) });
    } else if (pick === 1) {
      // Price exactly on a half cent: an odd cost at 50%, 150%… markup (L × m ≡ 5,000 mod 10,000).
      const odd = 2 * int(4_999_999) + 1;
      cases.push({ kind: random() < 0.5 ? "item" : "allowance", qtyMilli: 1_000, unitCostCents: odd, markupBps: 5_000 + 10_000 * int(4) });
    } else if (pick === 2) {
      // Price on a half cent at a 25% or 75% markup: cost ≡ 2 mod 4.
      const cost = 4 * int(24_999_999) + 2;
      cases.push({ kind: "item", qtyMilli: 1_000, unitCostCents: cost, markupBps: random() < 0.5 ? 2_500 : 7_500 });
    } else if (pick === 3) {
      cases.push({ kind: "credit", qtyMilli: 1_000, unitCostCents: spread(LIMITS.unitCostCentsMax), markupBps: 0 });
    } else {
      const kinds: LineKind[] = ["item", "allowance", "credit"];
      cases.push({
        kind: kinds[int(2)] ?? "item",
        qtyMilli: spread(LIMITS.qtyMilliMax),
        unitCostCents: spread(LIMITS.unitCostCentsMax),
        markupBps: spread(LIMITS.markupBpsMax),
      });
    }
  }
  return cases;
}

/** TypeScript's answer, or "refused" when it throws. */
function tsPrice(c: Case): string {
  try {
    return String(linePriceCents(c));
  } catch (error) {
    if (error instanceof RangeError) return "refused";
    throw error;
  }
}

describe("estimate math mirror", () => {
  it("Postgres and TypeScript give the same cost and price on 5,000 seeded lines", async () => {
    const all = generateCases(5_000);
    const priced = all.filter((c) => tsPrice(c) !== "refused");
    // The generator must actually cover what this test claims.
    expect(priced.length).toBeGreaterThan(4_000);
    expect(priced.some((c) => c.kind === "credit") && priced.some((c) => c.kind === "allowance")).toBe(true);
    expect(priced.filter((c) => c.kind !== "credit" && (c.qtyMilli * c.unitCostCents) % 1000 === 500).length).toBeGreaterThan(500);
    expect(
      priced.filter((c) => c.kind !== "credit" && (lineCostCents(c.qtyMilli, c.unitCostCents) * c.markupBps) % 10_000 === 5_000).length,
    ).toBeGreaterThan(500);

    const { rows } = await database().admin.query<{ i: number; cost: string; price: string }>(
      `select t.i, public.estimate_line_cost(t.q, t.c)::text as cost, public.estimate_line_price(t.k, t.q, t.c, t.m)::text as price
         from unnest($1::int[], $2::text[], $3::bigint[], $4::bigint[], $5::int[]) as t(i, k, q, c, m)
         order by t.i`,
      [priced.map((_, i) => i), priced.map((c) => c.kind), priced.map((c) => c.qtyMilli), priced.map((c) => c.unitCostCents), priced.map((c) => c.markupBps)],
    );
    expect(rows).toHaveLength(priced.length);
    const mismatches = rows.filter((row) => {
      const c = priced[row.i];
      if (c === undefined) return true;
      return row.price !== tsPrice(c) || row.cost !== String(lineCostCents(c.qtyMilli, c.unitCostCents));
    });
    expect(mismatches).toEqual([]);
    // The spec's example.
    expect(rows[0]).toMatchObject({ cost: "4863", price: "4863" });
  });

  it("both sides refuse a line priced over the cap and inputs out of range", async () => {
    const refused: Case[] = [
      { kind: "item", qtyMilli: LIMITS.qtyMilliMax, unitCostCents: LIMITS.unitCostCentsMax, markupBps: 0 },
      { kind: "item", qtyMilli: 100_001, unitCostCents: LIMITS.unitCostCentsMax, markupBps: 0 },
      { kind: "allowance", qtyMilli: 1_000, unitCostCents: LIMITS.unitCostCentsMax, markupBps: LIMITS.markupBpsMax + 1 },
      { kind: "item", qtyMilli: -1, unitCostCents: 100, markupBps: 0 },
      { kind: "item", qtyMilli: 1_000, unitCostCents: LIMITS.unitCostCentsMax + 1, markupBps: 0 },
      { kind: "credit", qtyMilli: 1_000, unitCostCents: -5, markupBps: 0 },
    ];
    // Exactly at the cap is allowed on both sides.
    const atCap: Case = { kind: "item", qtyMilli: 100_000, unitCostCents: LIMITS.unitCostCentsMax, markupBps: 0 };
    expect(tsPrice(atCap)).toBe(String(LIMITS.linePriceCentsMax));
    const { rows } = await database().admin.query<{ price: string }>("select public.estimate_line_price($1, $2, $3, $4)::text as price", [
      atCap.kind,
      atCap.qtyMilli,
      atCap.unitCostCents,
      atCap.markupBps,
    ]);
    expect(rows[0]?.price).toBe(String(LIMITS.linePriceCentsMax));

    for (const c of refused) {
      expect(tsPrice(c)).toBe("refused");
      expect(
        await sqlState(database().admin.query("select public.estimate_line_price($1, $2, $3, $4)", [c.kind, c.qtyMilli, c.unitCostCents, c.markupBps])),
      ).toBe("22003");
    }
    expect(await sqlState(database().admin.query("select public.estimate_line_cost(-1, 5)"))).toBe("22003");
    expect(await sqlState(database().admin.query("select public.estimate_line_price('discount', 1000, 5, 0)"))).toBe("22023");
  });

  it("the math functions are not callable by signed-in users", async () => {
    const { rows } = await database().admin.query<{ fn: string; can: boolean }>(
      `select f as fn, has_function_privilege('authenticated', f, 'execute') as can
         from unnest(array['public.estimate_line_cost(bigint, bigint)', 'public.estimate_line_price(text, bigint, bigint, integer)']) as f`,
    );
    expect(rows.every((r) => !r.can)).toBe(true);
  });
});
