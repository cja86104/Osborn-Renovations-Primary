import { describe, expect, it } from "vitest";
import type { ServerCtx } from "~/lib/auth/session.server";
import { endOfToday, leadErrorFor, loseSchema, monthStart, newLeadSchema, parseLeadSettings, postgrestValue, winLead } from "~/lib/leads.server";

const OWNER = "8d7a3c1e-2f4b-4c6d-9e8f-0a1b2c3d4e5f";
const REFERRER = "1d7a3c1e-2f4b-4c6d-9e8f-0a1b2c3d4e5f";
const base = {
  name: "Dana Miller",
  phone: "(717) 555-0148",
  email: "",
  address_line1: "221 Walnut Bottom Rd",
  city: "Mechanicsburg",
  description: "Kitchen remodel",
  source: "repeat_customer",
  ownerId: OWNER,
  nextStep: "Call back",
  nextStepDue: "2026-12-11T10:00",
};
const issues = (input: Record<string, unknown>) => {
  const result = newLeadSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
};

describe("newLeadSchema", () => {
  it("takes a quick add from a phone", () => {
    expect(issues(base)).toEqual([]);
  });
  it("a referral needs who referred them", () => {
    expect(issues({ ...base, source: "referral" })).toContain("referredBy: Choose who referred them.");
    expect(issues({ ...base, source: "referral", referredBy: REFERRER })).toEqual([]);
  });
  it("Other needs a note", () => {
    expect(issues({ ...base, source: "other" })).toContain("sourceNote: Say how they heard about you.");
  });
  it("a next step needs a date and time", () => {
    expect(issues({ ...base, nextStepDue: "" })).toContain("nextStepDue: Pick a date and time.");
  });
  it("a new customer needs a name and a phone or an email; a bad phone is refused", () => {
    expect(issues({ ...base, name: "", phone: "" })).toEqual(["name: Add their name.", "phone: Add a phone number or an email."]);
    expect(issues({ ...base, phone: "555-0148" })).toContain("phone: Use a 10-digit phone number.");
  });
  it("a new property needs a street address; an existing one doesn't", () => {
    expect(issues({ ...base, address_line1: "" })).toContain("address_line1: Add the job address.");
    expect(issues({ ...base, address_line1: "", propertyId: REFERRER })).toEqual([]);
  });
});

describe("loseSchema", () => {
  it("needs a reason, and a note for Other", () => {
    expect(loseSchema.safeParse({ reason: "price", note: "" }).success).toBe(true);
    expect(loseSchema.safeParse({ reason: "other", note: "" }).success).toBe(false);
    expect(loseSchema.safeParse({ reason: "", note: "x" }).success).toBe(false);
  });
});

describe("lead time windows", () => {
  it("this month and today end in the company timezone", () => {
    const now = new Date("2026-12-01T03:00:00Z"); // still Nov 30 in New York
    expect(monthStart(now, "America/New_York")).toBe("2026-11-01T04:00:00.000Z");
    expect(endOfToday(now, "America/New_York")).toBe("2026-12-01T05:00:00.000Z");
  });
});

describe("leadErrorFor", () => {
  it("turns database checks into plain words", () => {
    expect(leadErrorFor({ code: "23514", message: 'new row violates check constraint "leads_referral_has_referrer"' }).message).toBe(
      "Choose who referred them.",
    );
    expect(leadErrorFor({ code: "P0002", message: "Lead not found" }).kind).toBe("not_found");
    expect(leadErrorFor({ code: "22023", message: "This lead is closed" }).message).toBe("This lead is closed");
  });
});

describe("postgrestValue (final review #12)", () => {
  it("quotes typed text so commas, brackets and quotes can't break an or= filter", () => {
    expect(postgrestValue("a(b@c.de")).toBe('"a(b@c.de"');
    expect(postgrestValue('%Ann "Lo", Jr%')).toBe('"%Ann \\"Lo\\", Jr%"');
    expect(postgrestValue("back\\slash")).toBe('"back\\\\slash"');
  });
});

describe("winLead (branch review M-1)", () => {
  const fakeCtx = (error: { code: string; message: string }) =>
    ({ supabase: { rpc: () => Promise.resolve({ data: null, error }) } }) as unknown as ServerCtx;
  it("a Win that Postgres stopped as a deadlock asks to try again", async () => {
    const win = winLead(fakeCtx({ code: "40P01", message: "deadlock detected" }), "8d7a3c1e-2f4b-4c6d-9e8f-0a1b2c3d4e5f", { jobName: "Kitchen", invite: false });
    await expect(win).rejects.toMatchObject({ name: "LeadActionError", kind: "refused", message: "Someone else was changing this lead. Try again." });
  });
  it("other refusals are mapped as before", async () => {
    const win = winLead(fakeCtx({ code: "P0002", message: "Lead not found" }), "8d7a3c1e-2f4b-4c6d-9e8f-0a1b2c3d4e5f", { jobName: "Kitchen", invite: false });
    await expect(win).rejects.toMatchObject({ kind: "not_found" });
  });
});

describe("Settings · Leads (Phase 3B proposal fields)", () => {
  const form = {
    wait_new: "2",
    wait_contacted: "3",
    wait_site_visit: "2",
    wait_estimating: "5",
    wait_proposal_sent: "7",
    proposal_nudge_days: "3",
    proposal_price_view: "line_items",
    proposal_expiry_days: "45",
  };

  it("reads the default view and expiry days", () => {
    expect(parseLeadSettings(form)).toEqual({
      ok: true,
      data: { ...form, wait_new: 2, wait_contacted: 3, wait_site_visit: 2, wait_estimating: 5, wait_proposal_sent: 7, proposal_nudge_days: 3, proposal_expiry_days: 45, homeowner_messages_enabled: false },
    });
  });

  it("refuses expiry days outside 1 to 180 with its own wording", () => {
    for (const days of ["0", "181", "", "2.5"]) {
      expect(parseLeadSettings({ ...form, proposal_expiry_days: days }), days).toEqual({ ok: false, error: "Proposals expire after 1 to 180 days." });
    }
  });

  it("refuses a view that isn't one of the two", () => {
    expect(parseLeadSettings({ ...form, proposal_price_view: "costs" })).toEqual({ ok: false, error: "Choose what homeowners are shown." });
  });

  it("keeps the waits' wording for a wait or the nudge", () => {
    expect(parseLeadSettings({ ...form, wait_new: "61" })).toEqual({ ok: false, error: "Each wait is 1 to 60 days." });
    expect(parseLeadSettings({ ...form, proposal_nudge_days: "0" })).toEqual({ ok: false, error: "Each wait is 1 to 60 days." });
  });
});
