import { describe, expect, it } from "vitest";
import { isBusy } from "~/lib/navigation-busy";

describe("isBusy", () => {
  it("is quiet when nothing is loading or saving", () => {
    expect(isBusy("idle", [])).toBe(false);
    expect(isBusy("idle", ["idle", "idle"])).toBe(false);
  });

  it("shows the moment a tap opens another page or saves a form", () => {
    expect(isBusy("loading", [])).toBe(true);
    expect(isBusy("submitting", [])).toBe(true);
  });

  it("shows while a save that stays on the page is working", () => {
    expect(isBusy("idle", ["idle", "submitting"])).toBe(true);
    expect(isBusy("idle", ["loading"])).toBe(true);
  });
});
