import { describe, expect, it } from "vitest";
import { formatCents } from "~/lib/money";

describe("formatCents", () => {
  it("formats integer cents as US dollars", () => {
    expect(formatCents(9876)).toBe("$98.76");
    expect(formatCents(4250)).toBe("$42.50");
    expect(formatCents(0)).toBe("$0.00");
    expect(formatCents(123456789)).toBe("$1,234,567.89");
  });
});
