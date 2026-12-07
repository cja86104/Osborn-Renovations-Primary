import { describe, expect, it } from "vitest";
import { parseBootstrapArgs } from "../../scripts/lib/bootstrap-args";

const valid = [
  "--target", "testing",
  "--email", "John@Example.com",
  "--name", "John Osborn",
  "--company", "Osborn Renovations",
  "--timezone", "America/New_York",
  "--primary", "#0f2340",
  "--secondary", "#C8A878",
];

describe("parseBootstrapArgs", () => {
  it("parses a complete testing run and normalizes email and colors", () => {
    expect(parseBootstrapArgs(valid)).toEqual({
      target: "testing",
      email: "john@example.com",
      displayName: "John Osborn",
      legalName: "Osborn Renovations",
      timezone: "America/New_York",
      brandPrimary: "#0F2340",
      brandSecondary: "#C8A878",
    });
  });

  it("requires an explicit target", () => {
    const withoutTarget = valid.slice(2);
    expect(() => parseBootstrapArgs(withoutTarget)).toThrow(/--target/);
  });

  it("refuses production without the matching --confirm project ref", () => {
    const prod = ["--target", "production", ...valid.slice(2)];
    expect(() => parseBootstrapArgs(prod)).toThrow(/--confirm cggyplbjclillyggwuts/);
    expect(() => parseBootstrapArgs([...prod, "--confirm", "wrongref"])).toThrow(/--confirm/);
    expect(parseBootstrapArgs([...prod, "--confirm", "cggyplbjclillyggwuts"]).target).toBe("production");
  });

  it("rejects an unknown timezone", () => {
    const args = [...valid];
    args[args.indexOf("--timezone") + 1] = "Eastern";
    expect(() => parseBootstrapArgs(args)).toThrow(/timezone/);
  });

  it("rejects a color that is not hex", () => {
    const args = [...valid];
    args[args.indexOf("--primary") + 1] = "navy";
    expect(() => parseBootstrapArgs(args)).toThrow(/primary/);
  });

  it("rejects an invalid email", () => {
    const args = [...valid];
    args[args.indexOf("--email") + 1] = "john";
    expect(() => parseBootstrapArgs(args)).toThrow(/email/);
  });

  it("lists every missing option at once", () => {
    expect(() => parseBootstrapArgs(["--target", "testing"])).toThrow(/email.*name.*company.*timezone.*primary.*secondary/s);
  });
});
