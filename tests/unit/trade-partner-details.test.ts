import { describe, expect, it } from "vitest";
import { tradePartnerDetailsSchema } from "~/lib/trade-partners.server";

const message = (input: Record<string, string>) => {
  const result = tradePartnerDetailsSchema.safeParse(input);
  return result.success ? null : (result.error.issues[0]?.message ?? "");
};

describe("trade partner details input (spec 2026-12-14)", () => {
  it("stores a US phone as its 10 digits, however it was typed", () => {
    expect(tradePartnerDetailsSchema.parse({ name: "Pipes & Co", phone: "717.555.0148" }).phone).toBe("7175550148");
    expect(tradePartnerDetailsSchema.parse({ name: "Pipes & Co", phone: "+1 (717) 555-0148" }).phone).toBe("7175550148");
  });

  it("refuses a phone that isn't 10 digits", () => {
    expect(message({ name: "Pipes & Co", phone: "555-01" })).toBe("Use a 10-digit phone number.");
  });

  it("lowercases and checks the email", () => {
    expect(tradePartnerDetailsSchema.parse({ name: "Pipes & Co", email: " Bob@Example.COM " }).email).toBe("bob@example.com");
    expect(message({ name: "Pipes & Co", email: "bob@" })).toBe("Check the email address.");
  });

  it("blank and missing fields are null", () => {
    expect(tradePartnerDetailsSchema.parse({ name: " Pipes & Co ", trade: " ", contactName: "", phone: " ", email: "", city: "\t", notes: " \n " })).toEqual({
      name: "Pipes & Co",
      trade: null,
      contactName: null,
      phone: null,
      email: null,
      address: { address_line1: null, address_line2: null, city: null, region: null, postal_code: null },
      notes: null,
    });
  });

  it("keeps the address fields, trimmed", () => {
    const parsed = tradePartnerDetailsSchema.parse({
      name: "Pipes & Co",
      address_line1: " 221 Walnut Bottom Rd ",
      address_line2: "Suite 2",
      city: "Mechanicsburg",
      region: "PA",
      postal_code: "17055",
    });
    expect(parsed.address).toEqual({ address_line1: "221 Walnut Bottom Rd", address_line2: "Suite 2", city: "Mechanicsburg", region: "PA", postal_code: "17055" });
  });

  it("notes: CRLF becomes LF and the limit is counted in characters", () => {
    expect(tradePartnerDetailsSchema.parse({ name: "Pipes & Co", notes: "a\r\nb" }).notes).toBe("a\nb");
    expect(tradePartnerDetailsSchema.parse({ name: "Pipes & Co", notes: "😀".repeat(2000) }).notes).toHaveLength(4000);
    expect(message({ name: "Pipes & Co", notes: "a".repeat(2001) })).toBe("Office notes: use 2,000 characters or fewer.");
  });

  it("counts the name and the other fields in characters, as Postgres does (review M2)", () => {
    expect(tradePartnerDetailsSchema.parse({ name: "😀".repeat(160), contactName: "😀".repeat(120) }).name).toHaveLength(320);
    expect(message({ name: "😀".repeat(161) })).toBe("Use 160 characters or fewer.");
  });

  it("needs a name and keeps the other limits", () => {
    expect(message({ name: " " })).toBe("Give the company a name.");
    expect(message({ name: "a".repeat(161) })).toBe("Use 160 characters or fewer.");
    expect(message({ name: "Pipes & Co", trade: "a".repeat(81) })).toBe("Use 80 characters or fewer for the trade.");
    expect(message({ name: "Pipes & Co", contactName: "a".repeat(121) })).toBe("Main contact: use 120 characters or fewer.");
    expect(message({ name: "Pipes & Co", postal_code: "1".repeat(21) })).toBe("ZIP: use 20 characters or fewer.");
  });
});
