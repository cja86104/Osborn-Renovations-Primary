import { describe, expect, it } from "vitest";
import { loader } from "~/routes/_index";

describe("the bare / address", () => {
  it("forwards to the office, which sends signed-out visitors to sign-in", () => {
    const response = loader();
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe("/office");
  });
});
