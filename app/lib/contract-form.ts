/**
 * The Prepare contract form (Phase 4 spec §7; locked mockups Main, PrepareDesktop), browser-safe: what it starts with,
 * its payment schedule as the person types it, and the draft it saves. Send checks the whole contract again in
 * Postgres (prepare_contract); this only says early what would stop it.
 */
import { percentOf, scheduleRemainderCents, splitByPercent, type ContractCard, type ContractDraft, type DueKind } from "~/lib/contracts";
import { parseDollarsToCents } from "~/lib/cost-library";
import { LIMITS } from "~/lib/estimate-math";
import { newClientKey } from "~/lib/estimates";
import { formatCents } from "~/lib/money";

/** A saved estimate version's sections, to price a job won with no proposal (options agreed in person). */
export type PriceChoice = {
  versionId: string;
  number: number;
  title: string;
  sections: { id: string; name: string; recommendedOptionId: string; options: { id: string; name: string; priceCents: number }[] }[];
};

/** A payment as typed: `amount` is dollars, or a percent of the price until it is left. */
export type ScheduleRow = { key: string; name: string; amount: string; percent: number | null; dueKind: DueKind; dueOn: string; stage: string };
export type SignerRow = { key: string; name: string; email: string };
export type ContractForm = {
  source: ContractDraft["source"];
  rows: ScheduleRow[];
  startOn: string;
  finishOn: string;
  signers: SignerRow[];
  includeInsurance: boolean;
  tradePartnerIds: string[];
};

export const PAYMENTS_MAX = 20;
export const SIGNERS_MAX = 4;

export const blankPayment = (): ScheduleRow => ({ key: newClientKey(), name: "", amount: "", percent: null, dueKind: "on_signing", dueOn: "", stage: "" });
export const blankSigner = (): SignerRow => ({ key: newClientKey(), name: "", email: "" });

/** Each choice section's recommended option. */
export function recommendedPicks(choice: PriceChoice): Record<string, string> {
  return Object.fromEntries(choice.sections.filter((s) => s.options.length > 1).map((s) => [s.id, s.recommendedOptionId]));
}

/** The form as last saved, or what a new contract starts with. Trade partners who have left the job drop out. */
export function formFromCard(card: ContractCard, choices: PriceChoice[]): ContractForm {
  const draft = card.contract?.draft ?? null;
  const onJob = card.tradePartners.map((t) => t.id);
  const latest = choices[0];
  const saved = draft?.source ?? null;
  // A job with an accepted proposal is priced from it; prepare_contract refuses any other source.
  const source =
    card.proposal !== null
      ? null
      : saved !== null && choices.some((c) => c.versionId === saved.version)
        ? saved
        : latest === undefined
          ? null
          : { version: latest.versionId, picks: recommendedPicks(latest) };
  if (draft === null) {
    return {
      source,
      rows: [blankPayment()],
      startOn: "",
      finishOn: "",
      signers: [{ key: newClientKey(), name: card.customer?.name ?? "", email: card.customer?.email ?? "" }],
      includeInsurance: card.insuranceSet,
      tradePartnerIds: onJob,
    };
  }
  return {
    source,
    rows:
      draft.schedule.length === 0
        ? [blankPayment()]
        : draft.schedule.map((r) => ({
            key: newClientKey(),
            name: r.name,
            amount: r.amountCents === 0 ? "" : formatCents(r.amountCents),
            percent: null,
            dueKind: r.dueKind,
            dueOn: r.dueOn ?? "",
            stage: r.stage ?? "",
          })),
    startOn: draft.startOn ?? "",
    finishOn: draft.finishOn ?? "",
    signers: draft.signers.length === 0 ? [blankSigner()] : draft.signers.map((s) => ({ key: newClientKey(), ...s })),
    includeInsurance: draft.includeInsurance && card.insuranceSet,
    tradePartnerIds: draft.tradePartnerIds.filter((id) => onJob.includes(id)),
  };
}

/** The contract's price: the accepted proposal's, or the options agreed in person; null until every one is picked. */
export function formTotalCents(card: ContractCard, form: ContractForm, choices: PriceChoice[]): number | null {
  if (card.proposal !== null) return card.proposal.totalCents;
  const { source } = form;
  const choice = choices.find((c) => c.versionId === source?.version);
  if (source === null || choice === undefined) return null;
  let total = 0;
  for (const s of choice.sections) {
    const option = s.options.length === 1 ? s.options[0] : s.options.find((o) => o.id === source.picks[s.id]);
    if (option === undefined) return null;
    total += option.priceCents;
  }
  return total;
}

/** Dollars as cents; an empty amount is 0, and one that can't be read is null. */
function amountCents(text: string): number | null {
  return text.trim() === "" ? 0 : parseDollarsToCents(text, LIMITS.linePriceCentsMax);
}

const PERCENT = /^(\d{1,3}(?:\.\d{1,4})?)\s*%$/;

/**
 * Tidies the amount someone just typed: a percent becomes dollars, and dollars are written out in full. Once every
 * payment was given as a percent they are split together, so percents that make 100 add up to the price to the cent.
 */
export function commitAmount(rows: ScheduleRow[], key: string, totalCents: number | null): ScheduleRow[] {
  const typed = rows.find((r) => r.key === key);
  if (typed === undefined) return rows;
  const put = (over: Partial<ScheduleRow>) => rows.map((r) => (r.key === key ? { ...r, ...over } : r));
  const percent = Number(PERCENT.exec(typed.amount.trim())?.[1] ?? Number.NaN);
  if (Number.isNaN(percent)) {
    const cents = amountCents(typed.amount);
    if (cents === null) return put({ percent: null });
    const amount = typed.amount.trim() === "" ? "" : formatCents(cents);
    // Leaving a field without changing it keeps the percent it came from.
    return amount === typed.amount ? rows : put({ amount, percent: null });
  }
  if (totalCents === null) return rows;
  const next = put({ percent, amount: formatCents(Math.round((totalCents * percent) / 100)) });
  const percents = next.map((r) => r.percent).filter((p) => p !== null);
  if (percents.length < next.length) return next;
  const amounts = splitByPercent(totalCents, percents);
  return next.map((r, i) => ({ ...r, amount: formatCents(amounts[i] ?? 0) }));
}

/** A payment's share of the price ("33.33"), or null while there is nothing to show. */
export function shareText(row: ScheduleRow, totalCents: number | null): string | null {
  const cents = amountCents(row.amount);
  return cents === null || cents === 0 || totalCents === null ? null : percentOf(cents, totalCents);
}

/** How far the schedule is from the price, in words. `leftCents` is null while an amount can't be read. */
export function scheduleState(rows: ScheduleRow[], totalCents: number): { scheduledCents: number; leftCents: number | null; text: string } {
  const amounts = rows.map((r) => amountCents(r.amount));
  const scheduledCents = amounts.reduce<number>((sum, a) => sum + (a ?? 0), 0);
  if (amounts.includes(null)) return { scheduledCents, leftCents: null, text: "Check the amounts" };
  const payments = amounts.map((a) => ({ name: "", amountCents: a ?? 0, dueKind: "on_signing" as const, dueOn: null, stage: null }));
  const leftCents = scheduleRemainderCents(payments, totalCents);
  const text = leftCents === 0 ? "Adds up to the price" : leftCents > 0 ? `${formatCents(leftCents)} left to schedule` : `${formatCents(-leftCents)} over the price`;
  return { scheduledCents, leftCents, text };
}

/** What stops Send from here, or null. Postgres checks everything else (names, dates, emails) and says so. */
export function whyNotSend(card: ContractCard, form: ContractForm, choices: PriceChoice[]): string | null {
  if (!card.templateSaved) return "Save the contract template in Settings · Terms first";
  const total = formTotalCents(card, form, choices);
  if (total === null) return "Pick the estimate version and options agreed";
  const schedule = scheduleState(form.rows, total);
  return schedule.leftCents === 0 ? null : schedule.text;
}

/** The draft this form saves, or null while an amount can't be read. */
export function draftOf(form: ContractForm): ContractDraft | null {
  const schedule: ContractDraft["schedule"] = [];
  for (const r of form.rows) {
    const cents = amountCents(r.amount);
    if (cents === null) return null;
    schedule.push({
      name: r.name,
      amountCents: cents,
      dueKind: r.dueKind,
      dueOn: r.dueKind === "on_date" && r.dueOn !== "" ? r.dueOn : null,
      stage: r.dueKind === "at_stage" ? r.stage : null,
    });
  }
  return {
    source: form.source,
    schedule,
    startOn: form.startOn === "" ? null : form.startOn,
    finishOn: form.finishOn === "" ? null : form.finishOn,
    signers: form.signers.map(({ name, email }) => ({ name, email })),
    includeInsurance: form.includeInsurance,
    tradePartnerIds: form.tradePartnerIds,
  };
}
