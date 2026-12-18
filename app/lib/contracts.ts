/**
 * Contracts, browser-safe (Phase 4, spec docs/superpowers/specs/2026-12-17-phase-4-contracts-design.md): the payment
 * schedule's money, and the shape of a contract as a signer sees it. The Prepare form, the signing page and both PDFs
 * read these, so they agree to the cent.
 *
 * `shapeContractView` checks the JSON `contract_for_signer` returns by hand, with the proposal's field checks, and
 * refuses any cost, markup, margin or overhead field at any depth, as `shapeProposalView` does.
 */
import { PRICE_VIEWS, refuseCostKeys, shapeParts, shapeSection, type PriceView, type ProposalSection } from "~/lib/proposals";

const { obj, arr, str, strOrNull, int, oneOf, bool } = shapeParts;

export const DUE_KINDS = ["on_signing", "on_date", "at_stage"] as const;
export type DueKind = (typeof DUE_KINDS)[number];
export type PaymentRow = { name: string; amountCents: number; dueKind: DueKind; dueOn: string | null; stage: string | null };

/** What is left to schedule: the total less the rows. 0 means the schedule adds up; below 0, it is over. */
export function scheduleRemainderCents(rows: PaymentRow[], totalCents: number): number {
  return rows.reduce((left, r) => left - r.amountCents, totalCents);
}

/**
 * Amounts for percents of the total, each rounded to the cent. When the percents make 100, the last row takes what
 * the others leave, so the rows add up exactly; otherwise it is rounded like the rest and a remainder shows.
 */
export function splitByPercent(totalCents: number, percents: number[]): number[] {
  const amounts = percents.map((p) => Math.round((totalCents * p) / 100));
  const sum = percents.reduce((a, b) => a + b, 0);
  if (amounts.length > 0 && Math.abs(sum - 100) < 1e-9) {
    amounts[amounts.length - 1] = totalCents - amounts.slice(0, -1).reduce((a, b) => a + b, 0);
  }
  return amounts;
}

/** A row's share of the total with two decimals ("33.33"); "0.00" for a zero total. */
export function percentOf(amountCents: number, totalCents: number): string {
  return totalCents === 0 ? "0.00" : ((amountCents * 100) / totalCents).toFixed(2);
}

export type ContractTerm = { key: string; title: string; text: string; initial: boolean };
export type ContractView = {
  title: string;
  address: string | null;
  revision: number;
  priceView: PriceView;
  parties: {
    company: { legalName: string; identifiers: { label: string; value: string }[]; insurer: { name: string; policy: string } | null };
    homeowners: { name: string; email: string }[];
  };
  /** The chosen option of each section, so every section is fixed. */
  sections: ProposalSection[];
  exclusions: string | null;
  totalCents: number;
  schedule: PaymentRow[];
  startOn: string | null;
  finishOn: string | null;
  tradePartners: { name: string; trade: string }[];
  terms: ContractTerm[];
  warrantyTerms: string | null;
  paymentTerms: string | null;
  sentAt: string;
  sha256: string;
};

const P = "contract";

/** Checks and converts what `contract_for_signer` returns; throws ProposalShapeError on anything else. */
export function shapeContractView(raw: unknown): ContractView {
  refuseCostKeys(raw, P);
  const o = obj(raw, P);
  const priceView = oneOf(o, "price_view", PRICE_VIEWS, P);
  const parties = obj(o.parties, `${P}.parties`);
  const company = obj(parties.company, `${P}.parties.company`);
  const insurerRaw = company.insurer;
  const insurer =
    insurerRaw === null || insurerRaw === undefined
      ? null
      : (() => {
          const io = obj(insurerRaw, `${P}.parties.company.insurer`);
          return { name: str(io, "name", P), policy: str(io, "policy", P) };
        })();
  return {
    title: str(o, "title", P),
    address: strOrNull(o, "address", P),
    revision: int(o, "revision", P),
    priceView,
    parties: {
      company: {
        legalName: str(company, "legal_name", P),
        identifiers: arr(company.identifiers, `${P}.parties.company.identifiers`).map((v, i) => {
          const io = obj(v, `${P}.parties.company.identifiers[${String(i)}]`);
          return { label: str(io, "label", P), value: str(io, "value", P) };
        }),
        insurer,
      },
      homeowners: arr(parties.homeowners, `${P}.parties.homeowners`).map((v, i) => {
        const ho = obj(v, `${P}.parties.homeowners[${String(i)}]`);
        return { name: str(ho, "name", P), email: str(ho, "email", P) };
      }),
    },
    sections: arr(o.sections, `${P}.sections`).map((s, i) => shapeSection(s, priceView, `${P}.sections[${String(i)}]`)),
    exclusions: strOrNull(o, "exclusions", P),
    totalCents: int(o, "total_cents", P),
    schedule: arr(o.schedule, `${P}.schedule`).map((v, i) => {
      const r = obj(v, `${P}.schedule[${String(i)}]`);
      return {
        name: str(r, "name", P),
        amountCents: int(r, "amount_cents", P),
        dueKind: oneOf(r, "due_kind", DUE_KINDS, P),
        dueOn: strOrNull(r, "due_on", P),
        stage: strOrNull(r, "stage", P),
      };
    }),
    startOn: strOrNull(o, "start_on", P),
    finishOn: strOrNull(o, "finish_on", P),
    tradePartners: arr(o.trade_partners, `${P}.trade_partners`).map((v, i) => {
      const t = obj(v, `${P}.trade_partners[${String(i)}]`);
      return { name: str(t, "name", P), trade: str(t, "trade", P) };
    }),
    terms: arr(o.terms, `${P}.terms`).map((v, i) => {
      const t = obj(v, `${P}.terms[${String(i)}]`);
      return { key: str(t, "key", P), title: str(t, "title", P), text: str(t, "text", P), initial: bool(t, "initial", P) };
    }),
    warrantyTerms: strOrNull(o, "warranty_terms", P),
    paymentTerms: strOrNull(o, "payment_terms", P),
    sentAt: str(o, "sent_at", P),
    sha256: str(o, "sha256", P),
  };
}

/** The keys of the terms a signer must initial, in order. */
export function initialKeys(view: ContractView): string[] {
  return view.terms.filter((t) => t.initial).map((t) => t.key);
}
