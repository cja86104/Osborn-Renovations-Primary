import { useEffect, useRef } from "react";
import { data, Form, Link, useSubmit } from "react-router";
import { z } from "zod";
import { FaceTag } from "~/components/payments/FaceTag";
import { EmptyState } from "~/components/shell/PageHeader";
import { requireArea } from "~/lib/auth/area-guard.server";
import { formatCents } from "~/lib/money";
import { MONEY_SHOWS, moneyLines, moneyPage, SHOW_LABELS, type MoneyPage, type MoneyRow, type MoneyShow } from "~/lib/money-list";
import { moneyList } from "~/lib/invoices.server";
import { shortDay } from "~/lib/payments";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/office.money";

export function meta() {
  return [{ title: "Money · Command Center" }];
}

const showParam = z.enum(MONEY_SHOWS).nullable().catch(null);
const pagesParam = z.coerce.number().int().min(1).max(1000).catch(1);

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  const query = new URL(request.url).searchParams;
  const show = showParam.parse(query.get("show"));
  const pages = pagesParam.parse(query.get("pages") ?? 1);
  return data({ show, pages, page: moneyPage(await moneyList(session), show, pages) }, { headers: session.headers });
}

function address(show: MoneyShow | null, pages = 1): string {
  const query = new URLSearchParams({ ...(show === null ? {} : { show }), ...(pages === 1 ? {} : { pages: String(pages) }) }).toString();
  return query === "" ? "/office/money" : `/office/money?${query}`;
}

const NOTHING: Record<MoneyShow, string> = {
  review: "Nothing to review",
  open: "Nothing open",
  overdue: "Nothing overdue",
  processing: "Nothing on its way",
  paid: "Nothing paid yet",
};
/** Money on its way: the product's fixed blue status color, as in the locked mockup. */
const ON_ITS_WAY = "text-[#A9C0DE]";

/** Totals: four across on a desktop; on a phone what is owed, then the others in a short list. */
function Totals({ page }: { page: MoneyPage }) {
  const lines = moneyLines(page);
  const items = [
    { label: "Owed to you", cents: page.owed.cents, line: lines.owed, color: "text-ink" },
    { label: "Overdue", cents: page.overdue.cents, line: lines.overdue, color: page.overdue.count === 0 ? "text-ink" : "text-danger" },
    { label: "On its way", cents: page.processing.cents, line: lines.processing, color: ON_ITS_WAY },
    { label: "To review", cents: page.review.cents, line: lines.review, color: "text-accent" },
  ];
  return (
    <section aria-label="Totals" className="panel-cut border border-line-strong bg-surface/90 px-4 py-4.5 lg:px-6 lg:py-5.5">
      <dl className="m-0 grid grid-cols-1 gap-x-6 lg:grid-cols-4">
        {items.map((t, i) => (
          <div
            key={t.label}
            className={cn(
              "flex min-w-0 lg:flex-col lg:gap-1.5 lg:border-0 lg:py-0",
              i === 0 ? "flex-col gap-1.5 pb-3.5" : "items-baseline justify-between gap-3 py-1",
              i === 1 && "border-t border-line pt-3.5",
            )}
          >
            <dt className={cn("lg:hud lg:text-[11px] lg:text-ink-muted", i === 0 ? "hud text-[11px] text-ink-muted" : cn("text-[15px]", t.color))}>{t.label}</dt>
            <dd className={cn("tabular m-0 font-hud lg:text-[clamp(1.5rem,2.3vw,2.125rem)] lg:leading-none lg:font-semibold", i === 0 ? "text-[clamp(1.75rem,10vw,2.375rem)] leading-tight font-semibold" : "text-[15px]", t.color)}>
              {formatCents(t.cents)}
            </dd>
            <dd className="m-0 hidden text-[14px] text-ink-muted lg:block">{t.line}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Buttons on a desktop. */
function ShowLinks({ show, page }: { show: MoneyShow | null; page: MoneyPage }) {
  return (
    <nav aria-label="Show" className="hidden flex-wrap gap-2 lg:flex">
      {[null, ...MONEY_SHOWS].map((s) => (
        <Link
          key={s ?? "all"}
          to={address(s)}
          preventScrollReset
          aria-current={show === s ? "page" : undefined}
          className={cn(
            "inline-flex min-h-11 items-center border px-3.5 text-[14px] whitespace-nowrap no-underline",
            show === s ? "border-accent bg-accent font-semibold text-accent-ink" : "border-line font-medium text-ink hover:border-accent",
          )}
        >
          {s === null ? "All" : `${SHOW_LABELS[s]} ${String(page.counts[s])}`}
        </Link>
      ))}
    </nav>
  );
}

/** One list on a phone. */
function ShowPicker({ show, page }: { show: MoneyShow | null; page: MoneyPage }) {
  const submit = useSubmit();
  const picker = useRef<HTMLSelectElement>(null);
  const current = show ?? "";
  // A choice made before the page runs in the browser raises no change event here, so it is opened once it does.
  useEffect(() => {
    if (picker.current !== null && picker.current.value !== current) void submit(picker.current.form, { preventScrollReset: true });
  }, [current, submit]);
  return (
    <Form method="get" preventScrollReset className="flex flex-col gap-1.5 lg:hidden">
      <label htmlFor="show" className="text-[13px] text-ink-muted">
        Show
      </label>
      <select
        ref={picker}
        id="show"
        name="show"
        // The browser must not put back an earlier choice on a reload: it would be opened as if just chosen.
        autoComplete="off"
        defaultValue={current}
        onChange={(event) => {
          void submit(event.currentTarget.form, { preventScrollReset: true });
        }}
        className="min-h-12 rounded-sm border border-line-strong bg-(--cc-deep) px-3 text-base font-medium text-ink"
      >
        <option value="">All invoices ({page.total})</option>
        {MONEY_SHOWS.map((s) => (
          <option key={s} value={s}>
            {SHOW_LABELS[s]} ({page.counts[s]})
          </option>
        ))}
      </select>
      <noscript>
        <button type="submit" className="min-h-11 border border-line-strong px-3 text-ink">
          Show
        </button>
      </noscript>
    </Form>
  );
}

const TH = "hud border-b border-line-strong px-3.5 py-3 text-[10px] font-semibold text-ink-muted";
const TD = "border-b border-line px-3.5 py-3 text-[15px] align-middle group-last:border-b-0";

function InvoiceTable({ rows }: { rows: MoneyRow[] }) {
  return (
    <div className="hidden overflow-x-auto border border-line lg:block">
      <table className="w-full min-w-[760px] border-separate border-spacing-0">
        <caption className="sr-only">Invoices</caption>
        <thead>
          <tr>
            <th scope="col" className={cn(TH, "w-[9%] text-left")}>Invoice</th>
            <th scope="col" className={cn(TH, "w-[29%] text-left")}>Job</th>
            <th scope="col" className={cn(TH, "w-[20%] text-left")}>For</th>
            <th scope="col" className={cn(TH, "w-[12%] text-left")}>Due</th>
            <th scope="col" className={cn(TH, "w-[14%] text-right")}>Balance</th>
            <th scope="col" className={cn(TH, "w-[16%] text-right")}>State</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="group">
              <td className={cn(TD, "tabular font-hud text-accent")}>{r.number}</td>
              <th scope="row" className={cn(TD, "text-left font-normal")}>
                <Link to={`/office/jobs/${r.jobId}`} className="flex min-h-11 flex-col justify-center gap-0.5 text-ink no-underline [overflow-wrap:anywhere] hover:text-accent">
                  <span className="font-semibold">{r.jobName}</span>
                  <span className="text-[13px] text-ink-muted">{r.homeowners}</span>
                </Link>
              </th>
              <td className={cn(TD, "[overflow-wrap:anywhere]")}>{r.name}</td>
              <td className={cn(TD, "tabular font-hud whitespace-nowrap")}>{r.dueOn === null ? "When sent" : shortDay(r.dueOn)}</td>
              <td className={cn(TD, "tabular text-right font-hud font-semibold")}>{formatCents(r.balanceCents)}</td>
              <td className={cn(TD, "text-right")}>
                <FaceTag tag={r.tag} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function InvoiceList({ rows }: { rows: MoneyRow[] }) {
  return (
    <ul aria-label="Invoices" className="m-0 list-none p-0 lg:hidden">
      {rows.map((r) => (
        <li key={r.id} className="border-b border-line">
          <Link to={`/office/jobs/${r.jobId}`} className="flex justify-between gap-3 py-3.5 text-ink no-underline">
            <span className="flex min-w-0 flex-col gap-0.5 [overflow-wrap:anywhere]">
              <span className="text-base font-semibold">{r.jobName}</span>
              <span className="text-[14px] leading-snug text-ink-muted">
                {r.name} · {r.number}
              </span>
              <span className="text-[14px] leading-snug text-ink-muted">{r.homeowners}</span>
            </span>
            <span className="flex shrink-0 flex-col items-end gap-1.5">
              <span className="tabular font-hud text-base font-semibold">{formatCents(r.balanceCents)}</span>
              <FaceTag tag={r.tag} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Money (Phase 5A, locked mockups Money and MoneyPhone): every invoice across jobs, what needs someone first. */
export default function Money({ loaderData }: Route.ComponentProps) {
  const { show, pages, page } = loaderData;
  return (
    <div className="flex w-full min-w-0 flex-col gap-4.5 lg:gap-6">
      <h1 className="m-0 font-heading text-4xl leading-tight font-medium italic lg:text-[40px]">Money</h1>
      <Totals page={page} />
      {page.total === 0 ? (
        <EmptyState title="No invoices yet">A signed contract’s payments are billed from the job. Their invoices show here.</EmptyState>
      ) : (
        <>
          <ShowLinks show={show} page={page} />
          <ShowPicker key={show ?? "all"} show={show} page={page} />
          {page.rows.length === 0 ? (
            <EmptyState title={show === null ? "No invoices" : NOTHING[show]} />
          ) : (
            <>
              <InvoiceTable rows={page.rows} />
              <InvoiceList rows={page.rows} />
            </>
          )}
          {page.hidden > 0 && (
            <Link
              to={address(show, pages + 1)}
              preventScrollReset
              className="inline-flex min-h-12 items-center justify-center self-stretch border border-line-strong px-5 text-ink no-underline hover:border-accent lg:self-center"
            >
              Show more paid invoices ({page.hidden} left)
            </Link>
          )}
        </>
      )}
    </div>
  );
}
