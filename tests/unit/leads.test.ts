import { describe, expect, it } from "vitest";
import {
  leadCounts,
  pinLabel,
  visitDayLabel,
  defaultJobName,
  formatPhone,
  instantToLocalInput,
  isOverdue,
  LEAD_SOURCES,
  LOST_REASONS,
  leadStageLabel,
  localInputToInstant,
  normalizeEmail,
  normalizePhone,
  OPEN_LEAD_STAGES,
} from "~/lib/leads";

describe("lead helpers (Phase 2 spec §4–§7)", () => {
  it("normalizes US phone numbers to 10 digits", () => {
    expect(normalizePhone("(717) 555-0148")).toBe("7175550148");
    expect(normalizePhone("1-717-555-0148")).toBe("7175550148");
    expect(normalizePhone("+1 717 555 0148")).toBe("7175550148");
    expect(normalizePhone("555-0148")).toBeNull();
    expect(normalizePhone("")).toBeNull();
  });

  it("formats stored digits for reading", () => {
    expect(formatPhone("7175550148")).toBe("(717) 555-0148");
    expect(formatPhone("447700900123")).toBe("447700900123");
  });

  it("normalizes email", () => {
    expect(normalizeEmail(" Dana@Example.COM ")).toBe("dana@example.com");
    expect(normalizeEmail("not an email")).toBeNull();
    expect(normalizeEmail("")).toBeNull();
  });

  it("names the job after the customer's last name and the job line, within 160 characters", () => {
    expect(defaultJobName("Dana Miller", "Kitchen remodel")).toBe("Miller Kitchen remodel");
    expect(defaultJobName("Ray & Sue Keller", "Bathroom")).toBe("Keller Bathroom");
    expect(defaultJobName("Cher", "Deck")).toBe("Cher Deck");
    expect(defaultJobName("Dana Miller", "x".repeat(300))).toHaveLength(160);
  });

  it("a next step is overdue once its time has passed", () => {
    const now = new Date("2026-12-10T15:00:00Z");
    expect(isOverdue("2026-12-10T14:59:00Z", now)).toBe(true);
    expect(isOverdue("2026-12-10T15:01:00Z", now)).toBe(false);
  });

  it("turns a form's local date and time in the company timezone into an instant, and back", () => {
    expect(localInputToInstant("2026-12-11T10:00", "America/New_York")).toBe("2026-12-11T15:00:00.000Z");
    expect(localInputToInstant("2026-07-11T10:00", "America/New_York")).toBe("2026-07-11T14:00:00.000Z");
    expect(localInputToInstant("not a time", "America/New_York")).toBeNull();
    expect(instantToLocalInput("2026-12-11T15:00:00Z", "America/New_York")).toBe("2026-12-11T10:00");
  });

  it("has the agreed stages, sources and lost reasons, in order", () => {
    expect(OPEN_LEAD_STAGES.map(leadStageLabel)).toEqual(["New", "Contacted", "Site visit", "Estimating", "Proposal sent"]);
    expect(LEAD_SOURCES.map((s) => s.label)).toEqual(["Referral", "Repeat customer", "Yard sign or truck", "Website", "Other"]);
    expect(LOST_REASONS.map((r) => r.label)).toEqual(["Price", "Went with someone else", "Timing", "Not a fit for us", "No response", "Other"]);
  });
});

describe("call and directions links (spec §7.6)", () => {
  it("directions open Google Maps for the address on every device", async () => {
    const { directionsUrl, telUrl } = await import("~/lib/leads");
    expect(directionsUrl({ address_line1: "14 Pine St", address_line2: null, city: "Carlisle", region: "PA", postal_code: "17013" })).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=14%20Pine%20St%2C%20Carlisle%2C%20PA%2017013",
    );
    expect(telUrl("7175550148")).toBe("tel:+17175550148");
    expect(telUrl("447700900123")).toBe("tel:+447700900123");
  });
});

describe("deep review: impossible dates are refused", () => {
  it("takes a real date and time", () => {
    expect(localInputToInstant("2026-12-11T10:00", "America/New_York")).toBe("2026-12-11T15:00:00.000Z");
  });
  it("refuses a day, month, hour or minute that doesn't exist", () => {
    for (const bad of ["2026-02-31T10:00", "2026-13-01T10:00", "2026-00-10T10:00", "2026-12-00T10:00", "2026-12-11T24:00", "2026-12-11T10:60"]) {
      expect(localInputToInstant(bad, "America/New_York"), bad).toBeNull();
    }
  });
});

describe("deep review: Site visits shows the weekday first", () => {
  it("is 'Mon 14' as drawn, not '14 Mon'", () => {
    expect(visitDayLabel("2026-12-14T15:00:00Z", "America/New_York")).toBe("Mon 14");
  });
  it("uses the company's day, not the server's", () => {
    // 1:00 AM UTC on the 15th is still Monday the 14th in New York.
    expect(visitDayLabel("2026-12-15T01:00:00Z", "America/New_York")).toBe("Mon 14");
  });
});

describe("deep review: the pin line says how the pin was set", () => {
  it("names each way", () => {
    expect(pinLabel(true, "address")).toBe("Pinned from the address");
    expect(pinLabel(true, "hand")).toBe("Pinned by hand on the map");
    expect(pinLabel(true, null)).toBe("Pinned on the map");
    expect(pinLabel(false, null)).toBe("No map pin yet");
  });
});

describe("deep review: lead counts and the overdue count have no cap", () => {
  it("counts every open lead by stage and every overdue next step", () => {
    const now = new Date("2026-12-10T12:00:00Z");
    const past = "2026-12-09T12:00:00Z";
    const future = "2026-12-12T12:00:00Z";
    const rows = [
      ...Array.from({ length: 25 }, () => ({ stage: "new", next_step_due: past })),
      { stage: "contacted", next_step_due: future },
      { stage: "proposal_sent", next_step_due: past },
    ];
    const counts = leadCounts(rows, now);
    expect(counts.overdue).toBe(26);
    expect(counts.byStage).toEqual([
      { stage: "new", count: 25 },
      { stage: "contacted", count: 1 },
      { stage: "site_visit", count: 0 },
      { stage: "estimating", count: 0 },
      { stage: "proposal_sent", count: 1 },
    ]);
  });
});
