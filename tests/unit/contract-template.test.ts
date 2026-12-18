import { describe, expect, it } from "vitest";
import { contractTemplateSchema } from "~/lib/contract-template.server";

const KEY = "0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e";
const post = (sections: unknown) => ({ sections: JSON.stringify(sections) });
const message = (sections: unknown) => {
  const r = contractTemplateSchema.safeParse(post(sections));
  return r.success ? null : r.error.issues[0]?.message;
};

describe("the contract template form", () => {
  it("reads sections, trims them and makes line breaks LF", () => {
    const r = contractTemplateSchema.parse(post([{ key: KEY, title: "  Scope ", text: " Line one\r\nLine two ", initial: true }, { key: null, title: "Warranty", text: "One year.", initial: false }]));
    expect(r).toEqual([
      { key: KEY, title: "Scope", text: "Line one\nLine two", initial: true },
      { key: null, title: "Warranty", text: "One year.", initial: false },
    ]);
  });

  it("needs at least one section and allows up to 40", () => {
    expect(message([])).toBe("Add at least one section.");
    const s = (i: number) => ({ key: null, title: `S${String(i)}`, text: "T.", initial: false });
    expect(message(Array.from({ length: 41 }, (_, i) => s(i)))).toBe("Use 40 sections or fewer.");
    expect(contractTemplateSchema.safeParse(post(Array.from({ length: 40 }, (_, i) => s(i)))).success).toBe(true);
  });

  it("counts characters as the database does", () => {
    expect(contractTemplateSchema.safeParse(post([{ key: null, title: "T", text: "😀".repeat(20000), initial: false }])).success).toBe(true);
    expect(message([{ key: null, title: "T", text: "😀".repeat(20001), initial: false }])).toBe("Section 1: use 20,000 characters or fewer.");
    expect(message([{ key: null, title: "x".repeat(121), text: "T.", initial: false }])).toBe("Section 1: use a title of 120 characters or fewer.");
  });

  it("names the section missing a title or text", () => {
    expect(message([{ key: null, title: "A", text: "A.", initial: false }, { key: null, title: " ", text: "B.", initial: false }])).toBe("Section 2 needs a title.");
    expect(message([{ key: null, title: "A", text: " ", initial: false }])).toBe("Section 1 needs its text.");
  });

  it("refuses anything that isn't a list of sections", () => {
    expect(message("nope")).toBe("The template didn't arrive. Reload the page and try again.");
    expect(contractTemplateSchema.safeParse({ sections: "{" }).success).toBe(false);
  });
});
