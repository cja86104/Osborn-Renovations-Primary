/**
 * Staff pay, browser-safe (0037; spec 2026-12-15-staff-pay-design.md): the pay types, reading a typed amount, the pay
 * in force on a day and the line People shows. Only owners ever receive pay; the Zod form schema is in
 * people.server.ts. Money is integer cents.
 */
import { readDecimal } from "~/lib/cost-library";
import { formatCents } from "~/lib/money";

export const PAY_TYPES = ["hourly", "daily", "weekly", "monthly", "yearly", "per_job"] as const;
export type PayType = (typeof PAY_TYPES)[number];
export type Pay = { type: PayType; cents: number };

export const PAY_TYPE_LABELS: Record<PayType, string> = {
  hourly: "Hourly",
  daily: "Daily",
  weekly: "Weekly",
  monthly: "Monthly",
  yearly: "Yearly salary",
  per_job: "Per job or contract",
};

/** What follows the amount: "$37.00 an hour". */
export const PAY_PER: Record<PayType, string> = {
  hourly: "an hour",
  daily: "a day",
  weekly: "a week",
  monthly: "a month",
  yearly: "a year",
  per_job: "per job",
};

/** $10,000,000.00, the most the database takes (staff_pay_amount). */
export const PAY_MAX_CENTS = 1_000_000_000;

export function isPayType(value: string): value is PayType {
  return (PAY_TYPES as readonly string[]).includes(value);
}

/** "$1,200" → 120000 cents; a message people can act on otherwise. */
export function readPayAmount(text: string): { cents: number } | { error: string } {
  // readDecimal also reads percentages ("37%"); pay is dollars only.
  if (text.includes("%")) return { error: "Use dollars and cents, like 37.50." };
  const r = readDecimal(text, 2, PAY_MAX_CENTS);
  if ("value" in r) return r.value === 0 ? { error: "Enter an amount above $0." } : { cents: r.value };
  const error = {
    empty: "Enter the amount.",
    negative: "Enter an amount above $0.",
    format: "Use dollars and cents, like 37.50.",
    decimals: "Use dollars and cents, like 37.50.",
    max: "Use $10,000,000.00 or less.",
  }[r.problem];
  return { error };
}

/** The pay in force on `today` (YYYY-MM-DD): the latest entry already started; none when that entry cleared pay. */
export function currentPay(
  entries: readonly { starts_on: string; pay_type: string | null; amount_cents: number | null }[],
  today: string,
): Pay | null {
  let latest: (typeof entries)[number] | null = null;
  for (const entry of entries) {
    if (entry.starts_on > today) continue;
    if (latest === null || entry.starts_on > latest.starts_on) latest = entry;
  }
  if (latest === null || latest.pay_type === null || latest.amount_cents === null || !isPayType(latest.pay_type)) return null;
  return { type: latest.pay_type, cents: latest.amount_cents };
}

/** "$37.00 an hour", or the role rate the person falls back to. */
export function payLine(pay: Pay | null, roleLabel: string, roleRateCents: number | null): string {
  if (pay !== null) return `${formatCents(pay.cents)} ${PAY_PER[pay.type]}`;
  return `uses the ${roleLabel} rate (${roleRateCents === null ? "not set yet" : `${formatCents(roleRateCents)} an hour`})`;
}

/** The Pay box's hint: the company rate for the chosen role that applies when no pay is entered (locked mockup). */
export function payHint(roleLabel: string, roleRateCents: number | null): string {
  const rate = roleRateCents === null ? `${roleLabel}, not set yet` : `${roleLabel} ${formatCents(roleRateCents)} an hour`;
  return `Leave empty to use the company rate for the role: ${rate} (Settings · Labor rates). You can change it later in People · Staff.`;
}
