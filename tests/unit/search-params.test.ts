import { describe, expect, it } from "vitest";
import { brandSlotParam, jobParam, signInMethodParam } from "~/lib/search-params";

const url = (query: string) => new URL(`https://app.test/x${query}`);

describe("jobParam", () => {
  it("accepts a job id (uuid)", () => {
    expect(jobParam(url("?job=3f1c2a4e-1b2c-4d5e-8f90-123456789abc"))).toBe("3f1c2a4e-1b2c-4d5e-8f90-123456789abc");
  });
  it("ignores anything that is not a uuid", () => {
    expect(jobParam(url("?job=../../etc"))).toBeNull();
    expect(jobParam(url("?job="))).toBeNull();
    expect(jobParam(url(""))).toBeNull();
  });
});

describe("signInMethodParam", () => {
  it("password only when asked for exactly", () => {
    expect(signInMethodParam(url("?method=password"))).toBe("password");
    expect(signInMethodParam(url("?method=PASSWORD"))).toBe("link");
    expect(signInMethodParam(url(""))).toBe("link");
  });
});

describe("brandSlotParam", () => {
  it("one of the four brand slots, else the logo", () => {
    expect(brandSlotParam(url("?slot=icon"))).toBe("icon");
    expect(brandSlotParam(url("?slot=sign_in_image"))).toBe("sign_in_image");
    expect(brandSlotParam(url("?slot=evil"))).toBe("logo");
    expect(brandSlotParam(url(""))).toBe("logo");
  });
});
