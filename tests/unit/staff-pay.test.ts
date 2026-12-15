import { describe, expect, it } from "vitest";
import { currentPay, PAY_PER, PAY_TYPE_LABELS, PAY_TYPES, payHint, payLine, readPayAmount } from "~/lib/staff-pay";

describe("pay types", () => {
  it("lists the six ways John pays people, in the form's order, with their labels", () => {
    expect(PAY_TYPES).toEqual(["hourly", "daily", "weekly", "monthly", "yearly", "per_job"]);
    expect(PAY_TYPES.map((t) => PAY_TYPE_LABELS[t])).toEqual(["Hourly", "Daily", "Weekly", "Monthly", "Yearly salary", "Per job or contract"]);
    expect(PAY_TYPES.map((t) => PAY_PER[t])).toEqual(["an hour", "a day", "a week", "a month", "a year", "per job"]);
  });
});

describe("readPayAmount", () => {
  it.each([
    ["$1,200", 120000],
    ["37", 3700],
    ["37.5", 3750],
    ["0.01", 1],
    ["10,000,000.00", 1_000_000_000],
  ])("reads %s as %i cents", (text, cents) => {
    expect(readPayAmount(text)).toEqual({ cents });
  });

  it.each([
    ["", "Enter the amount."],
    ["  ", "Enter the amount."],
    ["0", "Enter an amount above $0."],
    ["-5", "Enter an amount above $0."],
    ["12.345", "Use dollars and cents, like 37.50."],
    ["twelve", "Use dollars and cents, like 37.50."],
    ["37%", "Use dollars and cents, like 37.50."],
    ["10000000.01", "Use $10,000,000.00 or less."],
  ])("refuses %j", (text, error) => {
    expect(readPayAmount(text)).toEqual({ error });
  });
});

describe("currentPay", () => {
  const today = "2026-12-15";
  it("takes the latest entry that has started", () => {
    expect(
      currentPay(
        [
          { starts_on: "2026-01-01", pay_type: "hourly", amount_cents: 3500 },
          { starts_on: "2026-12-15", pay_type: "hourly", amount_cents: 3700 },
          { starts_on: "2026-06-01", pay_type: "hourly", amount_cents: 3600 },
        ],
        today,
      ),
    ).toEqual({ type: "hourly", cents: 3700 });
  });
  it("ignores an entry starting later", () => {
    expect(currentPay([{ starts_on: "2026-12-16", pay_type: "daily", amount_cents: 24000 }], today)).toBeNull();
  });
  it("is none when the latest entry cleared pay", () => {
    expect(
      currentPay(
        [
          { starts_on: "2026-01-01", pay_type: "hourly", amount_cents: 3500 },
          { starts_on: "2026-12-01", pay_type: null, amount_cents: null },
        ],
        today,
      ),
    ).toBeNull();
  });
  it("is none for an unknown type", () => {
    expect(currentPay([{ starts_on: "2026-01-01", pay_type: "fortnightly", amount_cents: 3500 }], today)).toBeNull();
  });
});

describe("payLine", () => {
  it("says the person's own pay", () => {
    expect(payLine({ type: "hourly", cents: 3700 }, "Crew", 2500)).toBe("$37.00 an hour");
    expect(payLine({ type: "yearly", cents: 8_500_000 }, "Owner", null)).toBe("$85,000.00 a year");
    expect(payLine({ type: "per_job", cents: 450_000 }, "Crew", null)).toBe("$4,500.00 per job");
  });
  it("falls back to the role rate", () => {
    expect(payLine(null, "Crew", 2500)).toBe("uses the Crew rate ($25.00 an hour)");
    expect(payLine(null, "Office", null)).toBe("uses the Office rate (not set yet)");
  });
});

describe("payHint", () => {
  it("names the role's company rate the person falls back to (locked mockup)", () => {
    expect(payHint("Crew", 2500)).toBe(
      "Leave empty to use the company rate for the role: Crew $25.00 an hour (Settings · Labor rates). You can change it later in People · Staff.",
    );
    expect(payHint("Office", null)).toBe(
      "Leave empty to use the company rate for the role: Office, not set yet (Settings · Labor rates). You can change it later in People · Staff.",
    );
  });
});
