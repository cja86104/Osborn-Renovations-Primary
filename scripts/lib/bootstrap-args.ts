import { parseArgs } from "node:util";
import { parseHexColor } from "../../app/lib/theme/brand.ts";
import { PRODUCTION_PROJECT_REF } from "./production-guard.ts";

export type BootstrapTarget = "production" | "testing";

export type BootstrapInput = {
  target: BootstrapTarget;
  email: string;
  displayName: string;
  legalName: string;
  timezone: string;
  brandPrimary: string;
  brandSecondary: string;
};

const REQUIRED = ["email", "name", "company", "timezone", "primary", "secondary"] as const;

/** Parses and validates bootstrap-owner arguments; throws one error listing every problem. */
export function parseBootstrapArgs(argv: string[]): BootstrapInput {
  const { values } = parseArgs({
    args: argv,
    strict: true,
    options: {
      target: { type: "string" },
      confirm: { type: "string" },
      email: { type: "string" },
      name: { type: "string" },
      company: { type: "string" },
      timezone: { type: "string" },
      primary: { type: "string" },
      secondary: { type: "string" },
    },
  });

  const problems: string[] = [];
  const target = values.target;
  if (target !== "production" && target !== "testing") {
    problems.push("--target must be production or testing");
  }
  if (target === "production" && values.confirm !== PRODUCTION_PROJECT_REF) {
    problems.push(`production runs need --confirm ${PRODUCTION_PROJECT_REF}`);
  }
  const missing = REQUIRED.filter((key) => (values[key] ?? "").trim() === "");
  if (missing.length > 0) problems.push(`missing ${missing.map((m) => `--${m}`).join(", ")}`);

  const email = (values.email ?? "").trim().toLowerCase();
  if (email !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) problems.push("--email is not a valid email address");
  const timezone = (values.timezone ?? "").trim();
  if (timezone !== "" && !Intl.supportedValuesOf("timeZone").includes(timezone)) {
    problems.push(`--timezone ${timezone} is not a known IANA timezone (for example America/New_York)`);
  }
  const brandPrimary = parseHexColor(values.primary ?? "");
  if ((values.primary ?? "") !== "" && brandPrimary === null) problems.push("--primary must be a hex color like #0F2340");
  const brandSecondary = parseHexColor(values.secondary ?? "");
  if ((values.secondary ?? "") !== "" && brandSecondary === null) problems.push("--secondary must be a hex color like #C8A878");

  if (problems.length > 0 || brandPrimary === null || brandSecondary === null || (target !== "production" && target !== "testing")) {
    throw new Error(`Bootstrap arguments invalid:\n- ${problems.join("\n- ")}`);
  }
  return {
    target,
    email,
    displayName: (values.name ?? "").trim(),
    legalName: (values.company ?? "").trim(),
    timezone,
    brandPrimary,
    brandSecondary,
  };
}
