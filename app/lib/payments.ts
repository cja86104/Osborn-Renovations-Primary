/**
 * Invoices as the app shows them (Phase 5A; spec docs/superpowers/specs/2026-12-27-phase-5a-payments-design.md),
 * browser-safe: what an invoice's PDF is drawn from, and the words screens and PDF share.
 */
import { DUE_KINDS, type DueKind } from "~/lib/contracts";
import { ProposalShapeError, refuseCostKeys, shapeParts } from "~/lib/proposals";

const { obj, arr, str, strOrNull, int, oneOf } = shapeParts;

export type InvoiceView = {
  id: string;
  number: number;
  /** Payment `place` of `of` in the contract's schedule. */
  place: number;
  of: number;
  name: string;
  dueKind: DueKind;
  stage: string | null;
  jobName: string;
  address: string | null;
  homeowners: string[];
  amountCents: number;
  contractTotalCents: number;
  revision: number;
  /** Company calendar dates (YYYY-MM-DD). The invoice is due the day it is sent. */
  signedOn: string;
  day: string;
  /** As the signed contract names the company. */
  company: { legalName: string; identifiers: { label: string; value: string }[] };
};

/** What must never reach a homeowner: costs (as on proposals), and what a payment cost the company. */
function refuseFeeKeys(value: unknown, path: string): void {
  if (Array.isArray(value)) {
    value.forEach((v, i) => {
      refuseFeeKeys(v, `${path}[${String(i)}]`);
    });
  } else if (value !== null && typeof value === "object") {
    for (const [key, v] of Object.entries(value)) {
      if (/(^|_)fees?(_|$)/i.test(key)) throw new ProposalShapeError(`${path}.${key} is not allowed`);
      refuseFeeKeys(v, `${path}.${key}`);
    }
  }
}

const P = "invoice";

/** Checks and converts what the PDF is drawn from; throws ProposalShapeError on anything else. */
export function shapeInvoiceView(raw: unknown): InvoiceView {
  refuseCostKeys(raw, P);
  refuseFeeKeys(raw, P);
  const o = obj(raw, P);
  const company = obj(o.company, `${P}.company`);
  return {
    id: str(o, "id", P),
    number: int(o, "number", P),
    place: int(o, "place", P),
    of: int(o, "of", P),
    name: str(o, "name", P),
    dueKind: oneOf(o, "due_kind", DUE_KINDS, P),
    stage: strOrNull(o, "stage", P),
    jobName: str(o, "job_name", P),
    address: strOrNull(o, "address", P),
    homeowners: arr(o.homeowners, `${P}.homeowners`).map((v, i) => {
      if (typeof v !== "string") throw new ProposalShapeError(`${P}.homeowners[${String(i)}] must be text`);
      return v;
    }),
    amountCents: int(o, "amount_cents", P),
    contractTotalCents: int(o, "contract_total_cents", P),
    revision: int(o, "revision", P),
    signedOn: str(o, "signed_on", P),
    day: str(o, "day", P),
    company: {
      legalName: str(company, "legal_name", P),
      identifiers: arr(company.identifiers, `${P}.company.identifiers`).map((v, i) => {
        const io = obj(v, `${P}.company.identifiers[${String(i)}]`);
        return { label: str(io, "label", P), value: str(io, "value", P) };
      }),
    },
  };
}

/** Why a payment is due, in a sentence. A stage is the contract's own words, so it is quoted as written. */
export function whyDue(p: { dueKind: DueKind; stage: string | null }): string {
  if (p.dueKind === "at_stage" && p.stage !== null) return `Due at this stage: ${p.stage.replace(/\.+$/, "")}.`;
  return p.dueKind === "on_date" ? "Due on the date in the contract." : "Due when the contract was signed.";
}
