import type { ReactNode } from "react";
import { fieldClass, Input } from "~/components/ui/input";
import { shareText, type ScheduleRow } from "~/lib/contract-form";
import type { DueKind } from "~/lib/contracts";
import { cn } from "~/lib/utils";

const DUE: { value: DueKind; label: string }[] = [
  { value: "on_signing", label: "On signing" },
  { value: "on_date", label: "On a date" },
  { value: "at_stage", label: "At a stage" },
];
const COLUMNS = "lg:grid lg:grid-cols-[1.25rem_minmax(0,1fr)_9rem_minmax(0,1fr)_3.75rem_8.5rem_2.75rem] lg:items-center lg:gap-x-3";
/** Shown on a phone, read out on a desktop, where the column's heading says it. */
const LABEL = "text-xs text-ink-muted lg:sr-only";

/**
 * The payment schedule (locked mockups Main, PrepareDesktop): a card per payment on a phone, a table's rows on a
 * desktop, from the same fields. An amount may be typed as a percent; leaving the field turns it into dollars.
 */
export function ScheduleRows({
  rows,
  totalCents,
  onChange,
  onCommit,
  onRemove,
}: {
  rows: ScheduleRow[];
  totalCents: number | null;
  onChange: (key: string, over: Partial<ScheduleRow>) => void;
  /** The person left an amount: tidy it. */
  onCommit: (key: string) => void;
  onRemove: (key: string) => void;
}) {
  return (
    <div className="lg:border lg:border-line">
      <div className={cn("hidden border-b border-line-strong px-2.5 py-2.5", COLUMNS)} aria-hidden="true">
        {["#", "Payment", "Due", "Date or stage", "%", "Amount", ""].map((h) => (
          <span key={h} className={cn("hud text-[10px] font-semibold text-ink-muted", (h === "%" || h === "Amount") && "text-right")}>
            {h}
          </span>
        ))}
      </div>
      <ol className="m-0 flex list-none flex-col gap-2.5 p-0 lg:gap-0">
        {rows.map((r, i) => {
          const n = String(i + 1);
          const share = shareText(r, totalCents);
          const change = (over: Partial<ScheduleRow>) => {
            onChange(r.key, over);
          };
          return (
            <li key={r.key} className={cn("flex flex-wrap items-end gap-2 border border-line p-2.5 lg:border-0 lg:border-b lg:py-1.5 lg:last:border-b-0", COLUMNS)}>
              <span className="tabular hidden font-hud text-sm text-accent lg:block" aria-hidden="true">
                {n}
              </span>
              <Field id={`pay-name-${n}`} label={<>Payment {n}<span className="sr-only"> name</span></>} className="order-1 lg:order-none min-w-0 flex-1 basis-[calc(100%-8.75rem)]">
                <Input
                  id={`pay-name-${n}`}
                  value={r.name}
                  onChange={(e) => {
                    change({ name: e.currentTarget.value });
                  }}
                />
              </Field>
              <Field id={`pay-due-${n}`} label={<><span className="sr-only">Payment {n} </span>due</>} className={cn("order-3 lg:order-none capitalize lg:normal-case", r.dueKind === "on_signing" ? "flex-1" : "w-[7.5rem] lg:w-auto")}>
                <select
                  id={`pay-due-${n}`}
                  value={r.dueKind}
                  onChange={(e) => {
                    const dueKind = DUE.find((d) => d.value === e.currentTarget.value)?.value;
                    if (dueKind !== undefined) change({ dueKind });
                  }}
                  className={cn(fieldClass, "h-11 px-2 text-[15px]")}
                >
                  {DUE.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </Field>
              {r.dueKind === "on_signing" ? (
                <span className="hidden text-sm text-ink-muted lg:block" aria-hidden="true">
                  —
                </span>
              ) : (
                <div className="order-4 lg:order-none min-w-0 flex-1">
                  {r.dueKind === "on_date" ? (
                    <Input
                      type="date"
                      aria-label={`Payment ${n} due date`}
                      value={r.dueOn}
                      onChange={(e) => {
                        change({ dueOn: e.currentTarget.value });
                      }}
                      className="tabular"
                    />
                  ) : (
                    <Input
                      aria-label={`Payment ${n} stage`}
                      value={r.stage}
                      onChange={(e) => {
                        change({ stage: e.currentTarget.value });
                      }}
                    />
                  )}
                </div>
              )}
              <span className="tabular hidden text-right font-hud text-sm text-ink-muted lg:block">{share}</span>
              <Field
                id={`pay-amount-${n}`}
                label={
                  <>
                    <span className="sr-only">Payment {n} </span>
                    <span className="capitalize">amount</span>
                    {share !== null && <span className="tabular font-hud lg:hidden" aria-hidden="true">{` · ${share}%`}</span>}
                  </>
                }
                className="order-2 lg:order-none w-32 lg:w-auto"
              >
                <Input
                  id={`pay-amount-${n}`}
                  inputMode="text"
                  autoComplete="off"
                  value={r.amount}
                  onChange={(e) => {
                    change({ amount: e.currentTarget.value });
                  }}
                  onBlur={() => {
                    onCommit(r.key);
                  }}
                  className="tabular text-right font-hud text-[15px]"
                />
              </Field>
              {rows.length > 1 ? (
                <button
                  type="button"
                  aria-label={`Remove payment ${n}`}
                  onClick={() => {
                    onRemove(r.key);
                  }}
                  className="order-5 lg:order-none flex size-11 shrink-0 cursor-pointer items-center justify-center border border-line text-ink-muted hover:border-accent hover:text-ink"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                    <path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" />
                  </svg>
                </button>
              ) : (
                <span className="hidden lg:block" />
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Field({ id, label, className, children }: { id: string; label: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      {children}
    </div>
  );
}
