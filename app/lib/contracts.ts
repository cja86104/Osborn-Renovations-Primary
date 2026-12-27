/**
 * Contracts, browser-safe (Phase 4, spec docs/superpowers/specs/2026-12-17-phase-4-contracts-design.md): the payment
 * schedule's money, and the shape of a contract as a signer sees it. The Prepare form, the signing page and both PDFs
 * read these, so they agree to the cent.
 *
 * `shapeContractView` checks the JSON `contract_for_signer` returns by hand, with the proposal's field checks, and
 * refuses any cost, markup, margin or overhead field at any depth, as `shapeProposalView` does.
 */
import { formatDate } from "~/lib/clock";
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

export const CONTRACT_STATUSES = ["draft", "sent", "signed", "executed", "withdrawn", "cancelled"] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];
export const REQUEST_STATUSES = ["pending", "signed", "voided"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export type SignerRole = "homeowner" | "owner";

/** Why a signature was refused (sign_document, 0044), and what the page says. */
export const SIGN_REFUSALS = {
  voided: "This contract was replaced or withdrawn, so it can't be signed.",
  not_your_turn: "Every homeowner signs first. You can countersign after them.",
  changed: "This contract changed since you opened it. Reload the page to read the current one.",
} as const;
export type SignRefusal = keyof typeof SIGN_REFUSALS;

/** The Prepare form as it was last saved. */
export type ContractDraft = {
  /** Options agreed in person, for a job won with no proposal; null when the price is the accepted proposal's. */
  source: { version: string; picks: Record<string, string> } | null;
  schedule: PaymentRow[];
  startOn: string | null;
  finishOn: string | null;
  signers: { name: string; email: string }[];
  includeInsurance: boolean;
  tradePartnerIds: string[];
};

/** The job panel's Contract card, and what Prepare contract starts from (contract_card, 0044). */
export type ContractCard = {
  customer: { name: string; email: string | null } | null;
  proposal: {
    id: string;
    versionId: string;
    versionNumber: number;
    title: string;
    totalCents: number;
    priceView: PriceView;
    picks: Record<string, string>;
    acceptanceKind: "homeowner" | "in_person";
    paymentSchedule: string | null;
    timing: string | null;
  } | null;
  versions: { id: string; number: number; title: string; totalCents: number }[];
  tradePartners: { id: string; name: string; trade: string | null }[];
  insuranceSet: boolean;
  depositRules: string | null;
  templateSaved: boolean;
  messagesOn: boolean;
  contract: {
    id: string;
    status: ContractStatus;
    draft: ContractDraft;
    draftSavedAt: string | null;
    emailHeld: boolean;
    emailQueuedAt: string | null;
    withdrawn: { reason: string; at: string } | null;
    executedAt: string | null;
    cancelled: { agreedBy: string; reason: string; settlement: string | null; at: string } | null;
    revision: {
      id: string;
      number: number;
      sentAt: string | null;
      totalCents: number;
      sentPdfFileId: string | null;
      sentSha256: string | null;
      executedPdfFileId: string | null;
      executedSha256: string | null;
    } | null;
    signers: {
      requestId: string;
      role: SignerRole;
      name: string | null;
      email: string | null;
      status: RequestStatus;
      openedAt: string | null;
      signedAt: string | null;
      linkKey: string | null;
    }[];
    deliveries: { id: string; email: string; status: "queued" | "sent" | "failed"; attempts: number; updatedAt: string }[];
  } | null;
};

/** A contract as one of its signers opens it: the contract, their own request and where everyone stands. */
export type SignerContract = {
  view: ContractView;
  contractId: string;
  contractStatus: ContractStatus;
  /** False once a later revision was sent. */
  current: boolean;
  /** Their request on the current revision, when this one was replaced. */
  newerRequestId: string | null;
  sentPdfFileId: string | null;
  executedPdfFileId: string | null;
  request: { id: string; role: SignerRole; name: string | null; status: RequestStatus; voidReason: string | null; initialsRequired: string[]; signedAt: string | null };
  signers: { name: string; role: SignerRole; status: RequestStatus; signedAt: string | null }[];
};

/** A homeowner's contract in their list (my_contracts, 0044). */
export type MyContract = {
  requestId: string;
  contractId: string;
  title: string;
  status: ContractStatus;
  revision: number;
  sentAt: string;
  requestStatus: RequestStatus;
  signedAt: string | null;
};

// ───────────────────────── Words the page and the PDFs share ─────────────────────────

/** "Dec 19, 2026" for a calendar date (YYYY-MM-DD), whatever the viewer's time zone. */
export function contractDay(day: string): string {
  return formatDate(new Date(`${day}T12:00:00Z`), "UTC");
}

/** "Dana Miller and Sam Miller", "A, B and C". */
export function nameList(names: readonly string[]): string {
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;
}

/** When a payment is due, in words. */
export function dueText(row: PaymentRow): string {
  if (row.dueKind === "on_date" && row.dueOn !== null) return contractDay(row.dueOn);
  if (row.dueKind === "at_stage" && row.stage !== null) return row.stage;
  return "On signing";
}

/** "Work starts about Feb 8, 2027 and finishes about Mar 26, 2027.", or null when no date is given. */
export function datesText(view: Pick<ContractView, "startOn" | "finishOn">): string | null {
  const start = view.startOn === null ? null : `starts about ${contractDay(view.startOn)}`;
  const finish = view.finishOn === null ? null : `finishes about ${contractDay(view.finishOn)}`;
  return start === null && finish === null ? null : `Work ${[start, finish].filter((v) => v !== null).join(" and ")}.`;
}

/** "Plumbing by Keystone Plumbing." for each trade partner the contract names. */
export function tradePartnerTexts(view: Pick<ContractView, "tradePartners">): string[] {
  return view.tradePartners.map((t) => (t.trade === "" ? `${t.name} is a trade partner on this job.` : `${t.trade} by ${t.name}.`));
}

/** The numbered terms. A contract sent before 0045 keeps its warranty apart; it prints last, without initials. */
export function numberedTerms(view: Pick<ContractView, "terms" | "warrantyTerms">): (ContractTerm & { heading: string })[] {
  const terms = view.warrantyTerms === null ? view.terms : [...view.terms, { key: "warranty", title: "Warranty", text: view.warrantyTerms, initial: false }];
  return terms.map((t, i) => ({ ...t, heading: `${String(i + 1)} · ${t.title}` }));
}
