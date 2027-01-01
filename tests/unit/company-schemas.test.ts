import { describe, expect, it } from "vitest";
import {
  companyProfileSchema,
  financialSchema,
  identifierSchema,
  laborRateSchema,
  mapLocationSchema,
  notificationDefaultsSchema,
  termsSchema,
} from "~/lib/company.server";

const profile = {
  legalName: "Osborn Renovations LLC",
  dba: "",
  phone: "",
  email: "",
  addressLine1: "",
  addressLine2: "",
  city: "",
  region: "",
  postalCode: "",
  timezone: "America/New_York",
  brandPrimary: "#0f2340",
  brandSecondary: "#C8A878",
  trades: "",
  insurerName: "",
  insurerPolicyNumber: "",
};

describe("companyProfileSchema", () => {
  it("normalizes brand colors to uppercase #RRGGBB and empty text to null", () => {
    const parsed = companyProfileSchema.parse(profile);
    expect(parsed.brandPrimary).toBe("#0F2340");
    expect(parsed.dba).toBeNull();
    expect(parsed.trades).toEqual([]);
  });
  it("splits trades on commas and trims them", () => {
    expect(companyProfileSchema.parse({ ...profile, trades: " Kitchens, Baths ,, Roofing " }).trades).toEqual([
      "Kitchens",
      "Baths",
      "Roofing",
    ]);
  });
  it("rejects an unknown time zone", () => {
    expect(companyProfileSchema.safeParse({ ...profile, timezone: "Mars/Olympus" }).success).toBe(false);
  });
  it("rejects a bad hex color", () => {
    expect(companyProfileSchema.safeParse({ ...profile, brandPrimary: "navy" }).success).toBe(false);
  });
  it("keeps the insurer and policy number, trimmed, and treats empty as not set", () => {
    const set = companyProfileSchema.parse({ ...profile, insurerName: " Erie Insurance ", insurerPolicyNumber: " Q12-3456789 " });
    expect(set.insurerName).toBe("Erie Insurance");
    expect(set.insurerPolicyNumber).toBe("Q12-3456789");
    const unset = companyProfileSchema.parse(profile);
    expect(unset.insurerName).toBeNull();
    expect(unset.insurerPolicyNumber).toBeNull();
  });
  it("rejects an over-long insurer or policy number", () => {
    expect(companyProfileSchema.safeParse({ ...profile, insurerName: "x".repeat(201) }).success).toBe(false);
    expect(companyProfileSchema.safeParse({ ...profile, insurerPolicyNumber: "x".repeat(81) }).success).toBe(false);
  });
  it("rejects a malformed email and an empty legal name", () => {
    expect(companyProfileSchema.safeParse({ ...profile, email: "nope" }).success).toBe(false);
    expect(companyProfileSchema.safeParse({ ...profile, legalName: "  " }).success).toBe(false);
  });
});

describe("financialSchema", () => {
  it("turns percent text into basis points", () => {
    expect(financialSchema.parse({ markup: "18.5", overhead: "10", salesTax: "6" })).toEqual({
      markupBps: 1850,
      overheadBps: 1000,
      salesTaxBps: 600,
    });
  });
  it("keeps an empty field unset", () => {
    expect(financialSchema.parse({ markup: "", overhead: "", salesTax: "" })).toEqual({
      markupBps: null,
      overheadBps: null,
      salesTaxBps: null,
    });
  });
  it("rejects -1 and 101 and three decimals", () => {
    expect(financialSchema.safeParse({ markup: "-1", overhead: "", salesTax: "" }).success).toBe(false);
    expect(financialSchema.safeParse({ markup: "101", overhead: "", salesTax: "" }).success).toBe(false);
    expect(financialSchema.safeParse({ markup: "18.555", overhead: "", salesTax: "" }).success).toBe(false);
  });
});

describe("laborRateSchema", () => {
  const today = "2026-12-08";
  it("turns dollars into cents", () => {
    expect(
      laborRateSchema(today).parse({ role: "crew", rate: "42.50", effectiveFrom: "2026-12-08", confirmBackdate: "" }),
    ).toEqual({ role: "crew", rateCents: 4250, effectiveFrom: "2026-12-08" });
  });
  it("rejects three decimals", () => {
    expect(laborRateSchema(today).safeParse({ role: "crew", rate: "42.505", effectiveFrom: today, confirmBackdate: "" }).success).toBe(false);
  });
  it("rejects a past date unless the owner confirms backdating", () => {
    const past = { role: "crew", rate: "40", effectiveFrom: "2026-11-30" };
    expect(laborRateSchema(today).safeParse({ ...past, confirmBackdate: "" }).success).toBe(false);
    expect(laborRateSchema(today).safeParse({ ...past, confirmBackdate: "on" }).success).toBe(true);
  });
  it("only allows staff roles", () => {
    expect(laborRateSchema(today).safeParse({ role: "homeowner", rate: "40", effectiveFrom: today, confirmBackdate: "" }).success).toBe(false);
  });
});

describe("identifierSchema", () => {
  it("reads checkboxes and trims text", () => {
    expect(identifierSchema.parse({ label: " PA HIC ", value: " PA123456 ", showOnDocuments: "on", showOnWebsite: "" })).toEqual({
      label: "PA HIC",
      value: "PA123456",
      showOnDocuments: true,
      showOnWebsite: false,
    });
  });
});

describe("termsSchema", () => {
  it("keeps empty terms unset", () => {
    expect(termsSchema.parse({ warrantyTerms: " ", paymentTerms: "Net 15", depositRules: "" })).toEqual({
      warrantyTerms: null,
      paymentTerms: "Net 15",
      depositRules: null,
    });
  });

  // Phase 4: the contract wording moved to the contract template (0042), so the terms form no longer carries it.
  it("no longer reads the contract boilerplate", () => {
    expect(termsSchema.parse({ contractBoilerplate: "Old wording", warrantyTerms: "", paymentTerms: "", depositRules: "" })).not.toHaveProperty("contractBoilerplate");
  });
});

describe("mapLocationSchema", () => {
  it("accepts a view from the picker", () => {
    expect(mapLocationSchema.parse({ lat: "40.2015", lng: "-77.1889", zoom: "11.4" })).toEqual({ lat: 40.2015, lng: -77.1889, zoom: 11.4 });
  });
  it("rejects coordinates out of range", () => {
    expect(mapLocationSchema.safeParse({ lat: "95", lng: "0", zoom: "10" }).success).toBe(false);
  });
  it("rejects a missing latitude or longitude instead of reading it as 0", () => {
    expect(mapLocationSchema.safeParse({ lat: null, lng: "-77.1889", zoom: "11" }).success).toBe(false);
    expect(mapLocationSchema.safeParse({ lat: "40.2015", lng: null, zoom: "11" }).success).toBe(false);
  });
  it("rejects a blank latitude or longitude instead of reading it as 0", () => {
    expect(mapLocationSchema.safeParse({ lat: "", lng: "-77.1889", zoom: "11" }).success).toBe(false);
    expect(mapLocationSchema.safeParse({ lat: "40.2015", lng: "  ", zoom: "11" }).success).toBe(false);
    expect(mapLocationSchema.safeParse({ lat: "40.2015", lng: "-77.1889", zoom: "" }).success).toBe(false);
  });
  it("rejects text that is not a number", () => {
    expect(mapLocationSchema.safeParse({ lat: "north", lng: "-77.1889", zoom: "11" }).success).toBe(false);
  });
  it("accepts a literal 0 for latitude and longitude", () => {
    expect(mapLocationSchema.parse({ lat: "0", lng: "0", zoom: "4" })).toEqual({ lat: 0, lng: 0, zoom: 4 });
  });
});

describe("notificationDefaultsSchema", () => {
  it("builds the defaults object for every notification kind", () => {
    expect(
      notificationDefaultsSchema.parse({
        "job_assigned.inApp": "on",
        "job_assigned.email": "",
        "invitation_accepted.inApp": "on",
        "invitation_accepted.email": "on",
      }),
    ).toEqual({
      job_assigned: { inApp: true, email: false },
      invitation_accepted: { inApp: true, email: true },
      // Kinds left unticked on the form are saved as off, like any unticked box.
      message: { inApp: false, email: false },
      job_created: { inApp: false, email: false },
      trade_partner_added: { inApp: false, email: false },
      trade_partner_removed: { inApp: false, email: false },
      trade_partner_restored: { inApp: false, email: false },
      lead_created: { inApp: false, email: false },
      lead_assigned: { inApp: false, email: false },
      lead_stalled: { inApp: false, email: false },
      lead_overdue: { inApp: false, email: false },
      estimate_started: { inApp: false, email: false },
      estimate_version_saved: { inApp: false, email: false },
      staff_added: { inApp: false, email: false },
      proposal_opened: { inApp: false, email: false },
      proposal_accepted: { inApp: false, email: false },
      proposal_declined: { inApp: false, email: false },
      proposal_question: { inApp: false, email: false },
      proposal_stale_attempt: { inApp: false, email: false },
      contract_opened: { inApp: false, email: false },
      contract_signed: { inApp: false, email: false },
      contract_ready_to_countersign: { inApp: false, email: false },
      contract_executed: { inApp: false, email: false },
      invoice_to_review: { inApp: false, email: false },
      invoice_overdue: { inApp: false, email: false },
      quick_job_unpaid: { inApp: false, email: false },
      quick_job_moved: { inApp: false, email: false },
      quick_job_called_off: { inApp: false, email: false },
      payment_received: { inApp: false, email: false },
      payment_failed: { inApp: false, email: false },
      payment_overpaid: { inApp: false, email: false },
      payment_returned: { inApp: false, email: false },
      refund_failed: { inApp: false, email: false },
      payment_taken_back: { inApp: false, email: false },
    });
  });
});
