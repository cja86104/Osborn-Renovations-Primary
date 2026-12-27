import { useEffect, useState, type ReactNode } from "react";
import { Form, Link } from "react-router";
import { ScheduleRows } from "~/components/contract/ScheduleRows";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { fieldClass, Input } from "~/components/ui/input";
import {
  blankPayment,
  blankSigner,
  commitAmount,
  draftOf,
  formFromCard,
  formTotalCents,
  PAYMENTS_MAX,
  recommendedPicks,
  scheduleState,
  SIGNERS_MAX,
  whyNotSend,
  type ContractForm,
  type PriceChoice,
} from "~/lib/contract-form";
import { nameList, type ContractCard } from "~/lib/contracts";
import { formatCents } from "~/lib/money";
import { cn } from "~/lib/utils";

const LEGEND = "hud m-0 p-0 text-[11px] font-semibold text-ink-muted";
const CARD = "panel-cut flex flex-col gap-2.5 border border-line-strong bg-surface/90 p-3.5 lg:p-4";
const HINT = "m-0 text-xs leading-normal text-ink-muted";
const DASHED = "min-h-11 cursor-pointer border border-dashed border-line-strong bg-transparent px-3 text-sm font-medium text-ink hover:border-accent";

/** The accepted proposal in words, for the price card. */
export type AcceptedPrice = { pdfHref: string; when: string; how: string; scope: string; priceView: string };

/**
 * Prepare contract (locked mockups Main and PrepareDesktop; spec §7): the price from the accepted proposal, or the
 * options agreed in person, then the payment schedule, dates, homeowners who sign and what else the contract names.
 * Save draft keeps it as it is; Send waits until the payments add up to the price.
 */
export function PrepareContractForm({
  card,
  choices,
  accepted,
  insurer,
  templateNumber,
  leadPath,
  heading,
  busy,
  message,
  onDirty,
}: {
  card: ContractCard;
  choices: PriceChoice[];
  accepted: AcceptedPrice | null;
  insurer: string | null;
  templateNumber: number | null;
  leadPath: string;
  /** The page's title, beside the desktop's buttons. */
  heading: ReactNode;
  busy: boolean;
  message: ReactNode;
  onDirty: (dirty: boolean) => void;
}) {
  const [form, setForm] = useState<ContractForm>(() => formFromCard(card, choices));
  // What was last saved, as posted: this form as it opened, then each save the page has loaded again.
  const [savedAt, setSavedAt] = useState(card.contract?.draftSavedAt ?? null);
  const [posted, setPosted] = useState<string | null>(null);
  const [saved, setSaved] = useState(() => JSON.stringify(draftOf(form)));
  const stamp = card.contract?.draftSavedAt ?? null;
  if (stamp !== savedAt) {
    setSavedAt(stamp);
    if (posted !== null) setSaved(posted);
  }
  // Nothing typed before the page runs in the browser would be kept, so the fields wait for it.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setReady(true);
  }, []);

  const draft = draftOf(form);
  const json = JSON.stringify(draft);
  const dirty = json !== saved;
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);

  const set = (over: Partial<ContractForm>) => {
    setForm((f) => ({ ...f, ...over }));
  };
  const total = formTotalCents(card, form, choices);
  const schedule = total === null ? null : scheduleState(form.rows, total);
  const waiting = whyNotSend(card, form, choices);
  const revision = card.contract?.status === "sent" ? card.contract.revision : null;
  const signed = card.contract?.signers.filter((s) => s.role === "homeowner" && s.status === "signed").map((s) => s.name ?? "") ?? [];
  const locked = busy || !ready;
  const buttons = (className: string) => (
    <div className={cn("grid-cols-2 gap-2", className)}>
      <Button type="submit" name="intent" value="save" variant="secondary" className="min-h-12 lg:min-h-11 lg:px-5" disabled={locked || draft === null}>
        Save draft
      </Button>
      <Button type="submit" name="intent" value="send" variant="accent" className="panel-cut min-h-12 font-semibold lg:min-h-11 lg:px-6" disabled={locked || waiting !== null}>
        Send for signing
      </Button>
    </div>
  );

  return (
    <Form
      method="post"
      onSubmit={() => {
        setPosted(json);
      }}
      className="flex flex-col gap-5"
    >
      <input type="hidden" name="draft" value={json} />
      <div className="flex items-end justify-between gap-4 border-b border-line pb-3 lg:border-b-0 lg:pb-0">
        {heading}
        {buttons("hidden lg:grid")}
      </div>
      {message}
      {revision !== null && (
        <p className="m-0 border border-line-strong px-3 py-2.5 text-[13px] leading-normal text-accent">
          Revision {revision.number} is out for signing. Sending again makes revision {revision.number + 1} and the old links stop working
          {signed.length === 0 ? "." : `; ${nameList(signed)} ${signed.length === 1 ? "signs" : "sign"} again.`}
        </p>
      )}
      <fieldset disabled={locked} className="m-0 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5 border-0 p-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-start lg:gap-7">
        <div className="flex min-w-0 flex-col gap-5">
          {accepted !== null ? (
            <section className={CARD} aria-labelledby="scope-heading">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="scope-heading" className={LEGEND}>
                  Scope and price
                </h2>
                <span className="hud bg-success px-1.5 py-0.5 text-[10px] text-paper">{accepted.when}</span>
              </div>
              <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between lg:gap-5">
                <span className="text-[15px] leading-snug [overflow-wrap:anywhere]">{accepted.scope}</span>
                <span className="tabular shrink-0 font-hud text-3xl leading-none font-semibold">{total === null ? "" : formatCents(total)}</span>
              </div>
              <p className={cn(HINT, "text-[13px]")}>
                {accepted.how} {accepted.priceView}, as on the proposal. Fixed price; changes later come by signed change order.
              </p>
              <a href={accepted.pdfHref} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center self-start text-sm text-accent underline underline-offset-4">
                View the accepted proposal
              </a>
            </section>
          ) : (
            <AgreedInPerson form={form} choices={choices} totalCents={total} leadPath={leadPath} onChange={set} />
          )}

          <section className="flex flex-col gap-2.5" aria-labelledby="schedule-heading">
            <div className="flex flex-col gap-2 lg:flex-row lg:items-baseline lg:justify-between lg:gap-4">
              <h2 id="schedule-heading" className={LEGEND}>
                Payment schedule
              </h2>
              {card.depositRules !== null && (
                <p className="m-0 bg-surface px-2.5 py-2 text-xs leading-normal whitespace-pre-line text-ink-muted [overflow-wrap:anywhere] lg:bg-transparent lg:p-0">Deposit rules: {card.depositRules}</p>
              )}
            </div>
            {card.proposal?.paymentSchedule != null && (
              <p className={cn(HINT, "whitespace-pre-line [overflow-wrap:anywhere]")}>On the proposal: “{card.proposal.paymentSchedule}”</p>
            )}
            <ScheduleRows
              rows={form.rows}
              totalCents={total}
              onChange={(key, over) => {
                setForm((f) => ({ ...f, rows: f.rows.map((r) => (r.key === key ? { ...r, ...over } : r)) }));
              }}
              onCommit={(key) => {
                setForm((f) => ({ ...f, rows: commitAmount(f.rows, key, formTotalCents(card, f, choices)) }));
              }}
              onRemove={(key) => {
                setForm((f) => ({ ...f, rows: f.rows.filter((r) => r.key !== key) }));
              }}
            />
            <div className="flex items-center justify-between gap-3">
              <Button
                type="button"
                variant="secondary"
                disabled={form.rows.length >= PAYMENTS_MAX}
                onClick={() => {
                  setForm((f) => ({ ...f, rows: [...f.rows, blankPayment()] }));
                }}
              >
                Add payment
              </Button>
              {schedule !== null && total !== null && (
                <span className={cn("tabular text-right font-hud text-[13px] lg:text-sm", schedule.leftCents === 0 ? "text-success" : "text-accent")} role="status">
                  {formatCents(schedule.scheduledCents)} of {formatCents(total)}
                  <span className={cn("block font-sans lg:inline", schedule.leftCents === 0 && "text-ink-muted lg:text-success")}>
                    <span className="hidden lg:inline"> · </span>
                    {schedule.text}
                  </span>
                </span>
              )}
            </div>
            <p className={HINT}>Type an amount, or a percent of the price like 33.33%.</p>
          </section>

          <section className="grid grid-cols-2 gap-x-2 gap-y-1.5 lg:max-w-[520px] lg:gap-x-3" aria-labelledby="dates-heading">
            <h2 id="dates-heading" className={cn(LEGEND, "col-span-2 mb-0.5")}>
              Approximate dates
            </h2>
            {(
              [
                ["startOn", "Start"],
                ["finishOn", "Finish"],
              ] as const
            ).map(([name, label]) => (
              <label key={name} className="flex min-w-0 flex-col gap-1 text-xs text-ink-muted">
                {label}
                <Input
                  type="date"
                  value={form[name]}
                  onChange={(e) => {
                    set({ [name]: e.currentTarget.value });
                  }}
                  className="tabular min-w-0 px-2"
                />
              </label>
            ))}
            {card.proposal?.timing != null && <p className={cn(HINT, "col-span-2 whitespace-pre-line [overflow-wrap:anywhere]")}>On the proposal: “{card.proposal.timing}”</p>}
          </section>
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          <section className="flex flex-col gap-2 lg:panel-cut lg:border lg:border-line-strong lg:bg-surface/90 lg:p-4" aria-labelledby="signers-heading">
            <h2 id="signers-heading" className={LEGEND}>
              Homeowners who sign
            </h2>
            {form.signers.map((s, i) => {
              const n = String(i + 1);
              const change = (over: { name?: string; email?: string }) => {
                setForm((f) => ({ ...f, signers: f.signers.map((x) => (x.key === s.key ? { ...x, ...over } : x)) }));
              };
              return (
                <div key={s.key} className="flex flex-col gap-1.5 border border-line p-2.5 lg:border-0 lg:p-0 lg:pb-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
                    <span>
                      Signer {n}
                      {i === 0 && card.customer !== null && s.name === card.customer.name && " · the customer"}
                    </span>
                    {form.signers.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Remove signer ${n}`}
                        onClick={() => {
                          setForm((f) => ({ ...f, signers: f.signers.filter((x) => x.key !== s.key) }));
                        }}
                        className="-my-2 min-h-11 cursor-pointer px-2 text-[13px] text-accent hover:underline"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <Input
                    aria-label={`Signer ${n} name`}
                    placeholder="Full name"
                    autoComplete="off"
                    value={s.name}
                    onChange={(e) => {
                      change({ name: e.currentTarget.value });
                    }}
                  />
                  <Input
                    aria-label={`Signer ${n} email`}
                    placeholder="Email"
                    type="email"
                    autoComplete="off"
                    value={s.email}
                    onChange={(e) => {
                      change({ email: e.currentTarget.value });
                    }}
                  />
                </div>
              );
            })}
            {form.signers.length < SIGNERS_MAX && (
              <button
                type="button"
                className={DASHED}
                onClick={() => {
                  setForm((f) => ({ ...f, signers: [...f.signers, blankSigner()] }));
                }}
              >
                Add a homeowner (up to {SIGNERS_MAX})
              </button>
            )}
            <p className={HINT}>Homeowners sign first, in any order. Then an owner countersigns.</p>
          </section>

          <section className="flex flex-col gap-1.5 lg:panel-cut lg:border lg:border-line-strong lg:bg-surface/90 lg:p-4" aria-labelledby="also-heading">
            <h2 id="also-heading" className={cn(LEGEND, "mb-0.5")}>
              Also on the contract
            </h2>
            <Also
              checked={form.includeInsurance}
              disabled={!card.insuranceSet}
              title="Insurance"
              detail={insurer ?? "Add the insurer and policy number in Settings first"}
              onChange={(includeInsurance) => {
                set({ includeInsurance });
              }}
            />
            {card.tradePartners.map((t) => (
              <Also
                key={t.id}
                checked={form.tradePartnerIds.includes(t.id)}
                title={t.name}
                detail={`Trade partner on this job${t.trade === null ? "" : ` · ${t.trade}`}`}
                onChange={(on) => {
                  setForm((f) => ({ ...f, tradePartnerIds: on ? [...f.tradePartnerIds, t.id] : f.tradePartnerIds.filter((x) => x !== t.id) }));
                }}
              />
            ))}
            <p className={cn(HINT, "mt-1")}>
              {templateNumber === null ? "No contract template saved yet" : `Contract template version ${String(templateNumber)}`} ·{" "}
              <Link to="/office/settings/terms" className="text-accent underline underline-offset-4">
                Settings · Terms
              </Link>
            </p>
          </section>
          {!card.messagesOn && (
            <p className="m-0 border border-line-strong px-2.5 py-2 text-xs leading-normal text-accent">
              Homeowner emails are off. Sending saves the contract and holds the emails; copy each signer&apos;s link from the Contract card, or send the
              emails from there once they are on.
            </p>
          )}
        </div>
      </fieldset>
      {waiting !== null && (
        <p className="m-0 text-[13px] text-accent" role="note">
          {waiting}.
        </p>
      )}
      {buttons("grid lg:hidden")}
    </Form>
  );
}

function Also({ checked, disabled = false, title, detail, onChange }: { checked: boolean; disabled?: boolean; title: string; detail: string; onChange: (on: boolean) => void }) {
  return (
    <label className={cn("flex min-h-11 items-start gap-2.5 border px-2.5 py-2 text-sm lg:border-0 lg:px-0 lg:py-1", checked ? "border-accent bg-(--cc-raised) lg:bg-transparent" : "border-line text-ink-muted")}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => {
          onChange(e.currentTarget.checked);
        }}
        className="mt-0.5 size-4 shrink-0 accent-(--color-accent)"
      />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {title}
        <span className="block text-xs text-ink-muted">{detail}</span>
      </span>
    </label>
  );
}

/** A job won with no proposal: the saved version and the options agreed, recorded with whoever saves them. */
function AgreedInPerson({
  form,
  choices,
  totalCents,
  leadPath,
  onChange,
}: {
  form: ContractForm;
  choices: PriceChoice[];
  totalCents: number | null;
  leadPath: string;
  onChange: (over: Partial<ContractForm>) => void;
}) {
  const { source } = form;
  const choice = choices.find((c) => c.versionId === source?.version);
  return (
    <section className={CARD} aria-labelledby="scope-heading">
      <h2 id="scope-heading" className={LEGEND}>
        Scope and price
      </h2>
      {source === null || choice === undefined ? (
        <FormMessage tone="error">
          This job has no accepted proposal and no saved estimate version, so there is no price to put in a contract.{" "}
          <Link to={leadPath} className="underline underline-offset-4">
            Open its lead
          </Link>
        </FormMessage>
      ) : (
        <>
          <p className={cn(HINT, "text-[13px]")}>No proposal was accepted for this job. Pick what was agreed in person; it is recorded with your name and the date.</p>
          <label className="flex flex-col gap-1 text-xs text-ink-muted">
            Estimate version
            <select
              value={choice.versionId}
              onChange={(e) => {
                const next = choices.find((c) => c.versionId === e.currentTarget.value);
                if (next !== undefined) onChange({ source: { version: next.versionId, picks: recommendedPicks(next) } });
              }}
              className={cn(fieldClass, "h-11")}
            >
              {choices.map((c) => (
                <option key={c.versionId} value={c.versionId}>
                  Version {c.number} · {c.title}
                </option>
              ))}
            </select>
          </label>
          {choice.sections
            .filter((s) => s.options.length > 1)
            .map((s) => (
              <label key={s.id} className="flex flex-col gap-1 text-xs text-ink-muted">
                {s.name}
                <select
                  value={source.picks[s.id] ?? ""}
                  onChange={(e) => {
                    onChange({ source: { version: source.version, picks: { ...source.picks, [s.id]: e.currentTarget.value } } });
                  }}
                  className={cn(fieldClass, "h-11")}
                >
                  {s.options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name} · {formatCents(o.priceCents)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          <div className="flex items-baseline justify-between gap-3 border-t border-line pt-2">
            <span className="text-sm">Agreed price</span>
            <span className="tabular font-hud text-3xl leading-none font-semibold">{totalCents === null ? "" : formatCents(totalCents)}</span>
          </div>
        </>
      )}
    </section>
  );
}
