// What New quick job answers when it is sent (Phase 5B spec §5): each refusal names its box, and what is saved is what was typed.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { JobActionError } from "~/lib/jobs.server";
import type * as QuickServer from "~/lib/quick-jobs.server";
import { action, clientAction } from "~/routes/office.projects.quick";
import { clientAction as geocode } from "~/routes/api.geocode";
import { clientLoader as match } from "~/routes/api.leads.match";

const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("~/lib/auth/area-guard.server", () => ({ requireArea: () => Promise.resolve({ supabase: {}, headers: new Headers() }) }));
vi.mock("~/lib/company.server", () => ({ getCompanyPublic: () => Promise.resolve({ timezone: "America/New_York" }) }));
vi.mock("~/lib/geocode.server", () => ({ geocodeAddress: () => Promise.resolve({ status: "found", lat: 40.2, lng: -77.19 }) }));
vi.mock("~/lib/quick-jobs.server", async (original) => ({ ...(await original<typeof QuickServer>()), createQuickJob: create }));

const MARCUS = "0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e";
const BEN = "1f1e2d3c-4b5a-4968-8778-695a4b3c2d1e";
const TYPED: [string, string][] = [
  ["name", "Leaking sink"], ["workDetails", "Shutoff in the basement"], ["customerMode", "new"], ["customerId", ""], ["customerName", "Rosa Alvarez"], ["customerPhone", "717-555-0148"], ["customerEmail", ""],
  ["on_map", "on"], ["lat", ""], ["lng", ""], ["address_line1", "122 S Pitt St"], ["city", "Carlisle"], ["region", "PA"], ["postal_code", "17013"], ["going", MARCUS], ["going", BEN], ["day", "2027-03-04"], ["time", "13:30"], ["total", "185"],
];
async function send(over: Record<string, string> = {}) {
  const body = new FormData();
  for (const [key, value] of TYPED) body.append(key, over[key] ?? value);
  const request = new Request("https://app.example.test/office/projects/quick", { method: "POST", body });
  // The route reads only the request.
  const args = { request, params: {}, context: {} } as unknown as Parameters<typeof action>[0];
  return action(args);
}

beforeEach(() => {
  create.mockReset();
  create.mockResolvedValue({ id: "job-1" });
});

describe("sending New quick job", () => {
  it.each([
    ["name", { name: "  " }], ["total", { total: "0.49" }], ["workDetails", { workDetails: "x".repeat(4001) }], ["customer", { customerName: "" }], ["customer", { customerPhone: "" }],
    ["address", { address_line1: "   " }], ["when", { time: "" }], ["when", { day: "" }], ["going", { going: "not-a-person" }],
  ] as const)("a wrong %s is said beside it, and nothing is saved: %j", async (field, over) => {
    const answer = await send(over);
    expect(answer.data.field).toBe(field);
    expect(answer.data.message).not.toBe("");
    expect(answer.init?.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  it("saves everyone ticked, the company's own time, and the pin the address was found at, then opens the job", async () => {
    const went = await send().catch((thrown: unknown) => thrown);
    expect(went).toBeInstanceOf(Response);
    expect((went as Response).headers.get("Location")).toBe("/office/jobs/job-1");
    const saved: unknown = create.mock.calls[0]?.[1];
    expect(saved).toMatchObject({ name: "Leaking sink", going: [MARCUS, BEN], totalCents: 18500, workDetails: "Shutoff in the basement", site: { address_line1: "122 S Pitt St", site_lat: 40.2, site_pin_source: "address" } });
    expect(Date.parse((saved as { scheduledAt: string }).scheduledAt)).toBe(Date.parse("2027-03-04T18:30:00Z"));
  });

  it("what Postgres refuses is said on the form", async () => {
    create.mockRejectedValue(new JobActionError("refused", "Only active crew can be sent."));
    expect((await send()).data).toEqual({ message: "Only active crew can be sent.", field: null });
  });
});

describe("with no signal", () => {
  const offline = () => Promise.reject(new TypeError("Failed to fetch"));
  const signIn = new Response(null, { status: 302, headers: { Location: "/auth/sign-in" } });
  const redirected = vi.fn().mockRejectedValue(signIn);
  it("the address lookup and the customer search answer that they couldn't, so the form stays", async () => {
    expect(await geocode({ serverAction: offline } as unknown as Parameters<typeof geocode>[0])).toEqual({ status: "unavailable" });
    expect(await match({ serverLoader: offline } as unknown as Parameters<typeof match>[0])).toEqual({ customers: [], property: null, unanswered: true });
  });
  it("a person who was signed out still goes to sign in", async () => {
    await expect(geocode({ serverAction: redirected } as unknown as Parameters<typeof geocode>[0])).rejects.toBe(signIn);
    await expect(match({ serverLoader: redirected } as unknown as Parameters<typeof match>[0])).rejects.toBe(signIn);
  });
});

describe("creating it with no signal", () => {
  const args = (serverAction: () => Promise<unknown>) => ({ serverAction }) as unknown as Parameters<typeof clientAction>[0];
  it("answers in the form with an error status, so the router leaves the page and what was typed alone", async () => {
    const answer = await clientAction(args(() => Promise.reject(new TypeError("Failed to fetch"))));
    expect(answer).toMatchObject({ data: { field: null }, init: { status: 503 } });
    expect(JSON.stringify(answer)).toContain("No answer came back.");
  });
  it("a refusal and a redirect pass through as they are", async () => {
    const refusal = { message: "Pick a day and time.", field: "when" };
    expect(await clientAction(args(() => Promise.resolve(refusal)))).toEqual(refusal);
    const away = new Response(null, { status: 302 });
    await expect(clientAction(args(vi.fn().mockRejectedValue(away)))).rejects.toBe(away);
  });
});
