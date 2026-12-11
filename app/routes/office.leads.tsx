import { data, Form, Link, useActionData, useNavigation, useSearchParams } from "react-router";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { OverdueTag, overdueLabel, PlusIcon } from "~/components/leads/LeadParts";
import { EmptyState } from "~/components/shell/PageHeader";
import { requireArea } from "~/lib/auth/area-guard.server";
import { getCompanyPublic } from "~/lib/company.server";
import { initialsOf } from "~/lib/initials";
import { formatLeadTime, formatPhone, leadSourceLabel, leadStageLabel, lostReasonLabel, OPEN_LEAD_STAGES, type LeadStage } from "~/lib/leads";
import {
  customerIdSchema,
  LeadActionError,
  leadSummary,
  listArchivedCustomers,
  listBoardLeads,
  listLostLeads,
  restoreCustomer,
  type LeadCard,
} from "~/lib/leads.server";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/office.leads";

export function meta() {
  return [{ title: "Leads · Command Center" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  const url = new URL(request.url);
  const mine = url.searchParams.get("show") === "mine";
  const lost = url.searchParams.get("show") === "lost";
  const archived = url.searchParams.get("show") === "archived";
  // After a customer was deleted from their lead (spec 2026-12-10 customer archive): done, or photos left in storage.
  const deleted = url.searchParams.get("deleted");
  const now = new Date();
  const company = await getCompanyPublic(session.supabase);
  const timeZone = company?.timezone ?? "America/New_York";
  const [cards, lostCards, archivedCustomers, summary] = await Promise.all([
    lost || archived ? Promise.resolve([]) : listBoardLeads(session, now, timeZone, mine),
    lost ? listLostLeads(session, now) : Promise.resolve([]),
    archived ? listArchivedCustomers(session) : Promise.resolve([]),
    leadSummary(session, now, timeZone),
  ]);
  const deletedNotice =
    deleted === "done" ? "Customer deleted." : deleted === "photos" ? "Customer deleted. Some photo files couldn't be removed from storage; they're logged for cleanup." : null;
  return data({ cards, lostCards, archivedCustomers, summary, timeZone, nowIso: now.toISOString(), deletedNotice }, { headers: session.headers });
}

/** Restore from the Archived list (restore_customer, 0031): owner and office. */
export async function action({ request }: Route.ActionArgs) {
  const session = await requireArea(request, "office");
  const parsed = customerIdSchema.safeParse(Object.fromEntries(await request.formData()));
  if (!parsed.success) return data({ error: "That customer can't be restored.", ok: null }, { status: 400, headers: session.headers });
  try {
    await restoreCustomer(session, parsed.data.customerId);
    return data({ error: null, ok: "Customer restored." }, { headers: session.headers });
  } catch (error) {
    if (error instanceof LeadActionError) return data({ error: error.message, ok: null }, { status: error.kind === "not_found" ? 404 : 409, headers: session.headers });
    throw error;
  }
}

const COLUMNS: readonly LeadStage[] = [...OPEN_LEAD_STAGES, "won"];

function Card({ lead, timeZone, now }: { lead: LeadCard; timeZone: string; now: Date }) {
  return (
    <Link
      to={`/office/leads/${lead.id}`}
      className="panel-cut flex flex-col gap-1.5 border border-line-strong bg-surface/90 px-3 py-2.5 text-ink hover:bg-(--cc-raised)"
    >
      <span className="flex items-start justify-between gap-2">
        <span className="text-[15px] font-semibold">{lead.name}</span>
        <span
          title={`Owner: ${lead.ownerName}`}
          className="flex size-[26px] shrink-0 items-center justify-center rounded-full border border-line-strong text-[11px]"
        >
          <span className="sr-only">Owner </span>
          {initialsOf(lead.ownerName)}
        </span>
      </span>
      <span className="text-[13px] text-ink-muted">
        {lead.description}
        {lead.town === null ? "" : ` · ${lead.town}`}
      </span>
      {lead.stage === "won" ? (
        lead.hasJob ? (
          <span className="text-[12px] text-accent">Job created</span>
        ) : (
          <span className="text-[12px] text-danger">Job deleted · win again from the lead</span>
        )
      ) : lead.overdue && lead.nextStepDue !== null ? (
        <span className="self-start">
          <OverdueTag>
            {overdueLabel(lead.nextStepDue, now)} · {lead.nextStep}
          </OverdueTag>
        </span>
      ) : (
        lead.nextStepDue !== null && (
          <span className="text-[12px] text-accent">
            {lead.nextStep} · {formatLeadTime(lead.nextStepDue, timeZone)}
          </span>
        )
      )}
    </Link>
  );
}

function Toggle({ show }: { show: string | null }) {
  const options = [
    { value: null, label: "All" },
    { value: "mine", label: "Mine" },
    { value: "lost", label: "Lost" },
    { value: "archived", label: "Archived" },
  ] as const;
  return (
    <nav aria-label="Show" className="flex border border-line-strong">
      {options.map((o) => (
        <Link
          key={o.label}
          to={o.value === null ? "/office/leads" : `/office/leads?show=${o.value}`}
          aria-current={show === o.value ? "page" : undefined}
          className={cn(
            "hud flex min-h-10 items-center px-3.5 text-[11px]",
            show === o.value ? "bg-(--cc-raised) text-ink" : "text-ink-muted hover:text-ink",
          )}
        >
          {o.label}
        </Link>
      ))}
    </nav>
  );
}

/** Leads board (locked mockup LeadsBoard, spec §7.3): stage columns on desktops, a list grouped by stage on phones. */
export default function LeadsBoard({ loaderData }: Route.ComponentProps) {
  const { cards, lostCards, archivedCustomers, summary, timeZone, nowIso, deletedNotice } = loaderData;
  const result = useActionData<typeof action>();
  const busy = useNavigation().state === "submitting";
  const now = new Date(nowIso);
  const [params] = useSearchParams();
  const show = params.get("show");
  const open = cards.filter((c) => c.stage !== "won");
  const overdue = open.filter((c) => c.overdue).length;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div className="flex items-baseline gap-3.5">
          <h1 className="m-0 font-heading text-3xl font-semibold lg:text-4xl">Leads</h1>
          {show !== "lost" && show !== "archived" && (
            <span className="hud text-[11px] text-ink-muted">
              {open.length} open{overdue > 0 ? ` · ${String(overdue)} overdue` : ""}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Toggle show={show} />
          <Link to="/office/site-visits" className="hud flex min-h-10 items-center px-2 text-[11px] text-accent">
            Site visits
          </Link>
          <Link to="/office/leads/new" className="panel-cut flex min-h-11 items-center gap-2 bg-accent px-4 font-semibold text-accent-ink">
            <PlusIcon />
            New lead
          </Link>
        </div>
      </div>

      {deletedNotice !== null && <FormMessage tone="info">{deletedNotice}</FormMessage>}
      {result?.ok !== undefined && result.ok !== null && <FormMessage tone="info">{result.ok}</FormMessage>}
      {result?.error !== undefined && result.error !== null && <FormMessage tone="error">{result.error}</FormMessage>}

      {show === "archived" ? (
        archivedCustomers.length === 0 ? (
          <EmptyState title="No archived customers">Customers you archive from a lead show here, with Restore.</EmptyState>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Archived customers">
            {archivedCustomers.map((customer) => (
              <li key={customer.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border border-line px-3 py-2.5">
                <span className="font-semibold">{customer.name}</span>
                <span className="text-[13px] text-ink-muted">
                  {customer.phone === null ? (customer.email ?? "") : formatPhone(customer.phone)}
                </span>
                <span className="hud text-[11px] text-ink-muted">{`Archived ${formatLeadTime(customer.archivedAt, timeZone)}`}</span>
                <Form method="post" className="ml-auto">
                  <input type="hidden" name="customerId" value={customer.id} />
                  <Button type="submit" size="sm" variant="secondary" disabled={busy} aria-label={`Restore ${customer.name}`}>
                    Restore
                  </Button>
                </Form>
              </li>
            ))}
          </ul>
        )
      ) : show === "lost" ? (
        lostCards.length === 0 ? (
          <EmptyState title="No lost leads">Leads you mark lost show here with their reason.</EmptyState>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {lostCards.map((lead) => (
              <li key={lead.id}>
                <Link to={`/office/leads/${lead.id}`} className="flex flex-wrap items-baseline gap-x-3 border border-line px-3 py-2.5 text-ink hover:bg-(--cc-raised)">
                  <span className="font-semibold">{lead.name}</span>
                  <span className="text-[13px] text-ink-muted">{lead.description}</span>
                  <span className="hud text-[11px] text-danger">
                    {lostReasonLabel(lead.lostReason)}
                    {lead.lostNote === null ? "" : ` · ${lead.lostNote}`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )
      ) : cards.length === 0 ? (
        <EmptyState title={show === "mine" ? "No leads of yours" : "No leads yet"}>
          Add a lead when someone calls: name, phone, address and a next step.
        </EmptyState>
      ) : (
        <>
          {/* Phones: one list, grouped by stage. */}
          <div className="flex flex-col gap-4 lg:hidden">
            {COLUMNS.map((stage) => {
              const inStage = cards.filter((c) => c.stage === stage);
              if (inStage.length === 0) return null;
              return (
                <section key={stage} aria-labelledby={`phone-${stage}`} className="flex flex-col gap-2">
                  <h2 id={`phone-${stage}`} className="hud m-0 flex justify-between text-[11px] text-accent">
                    <span>{leadStageLabel(stage)}</span>
                    <span className="text-ink">{inStage.length}</span>
                  </h2>
                  {inStage.map((lead) => (
                    <Card key={lead.id} lead={lead} timeZone={timeZone} now={now} />
                  ))}
                </section>
              );
            })}
          </div>
          {/* Desktops: a column per stage. */}
          <div className="hidden overflow-x-auto border border-line lg:block">
            <div className="grid min-w-[75rem] grid-cols-6">
              {COLUMNS.map((stage) => {
                const inStage = cards.filter((c) => c.stage === stage);
                return (
                  <section key={stage} aria-labelledby={`col-${stage}`} className="flex flex-col border-r border-line last:border-r-0">
                    <div className="flex items-center justify-between border-b border-line-strong bg-surface px-3 py-2.5">
                      <h2 id={`col-${stage}`} className="hud m-0 text-[11px] text-accent">
                        {stage === "won" ? "Won this month" : leadStageLabel(stage)}
                      </h2>
                      <span className="hud text-[14px] font-semibold">{inStage.length}</span>
                    </div>
                    <div className="flex min-h-[26rem] flex-col gap-2.5 p-2.5">
                      {inStage.map((lead) => (
                        <Card key={lead.id} lead={lead} timeZone={timeZone} now={now} />
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        </>
      )}

      <div className="flex flex-wrap gap-4">
        <section aria-labelledby="this-month" className="panel-cut flex-[1_1_20rem] border border-line-strong bg-surface/90 px-4 py-3">
          <h2 id="this-month" className="hud m-0 mb-2 text-[11px] text-accent">
            This month
          </h2>
          <p className="m-0 flex flex-wrap gap-6 text-[15px]">
            <span>
              Won <b className="hud">{summary.won}</b>
            </span>
            <span>
              Lost <b className="hud">{summary.lost}</b>
              {summary.topLostReason === null ? "" : ` · ${lostReasonLabel(summary.topLostReason).toLowerCase()}`}
            </span>
          </p>
        </section>
        <section aria-labelledby="sources" className="panel-cut flex-[2_1_26rem] border border-line-strong bg-surface/90 px-4 py-3">
          <h2 id="sources" className="hud m-0 mb-2 text-[11px] text-accent">
            Where leads came from this month
          </h2>
          {summary.bySource.length === 0 ? (
            <p className="m-0 text-[15px] text-ink-muted">No new leads yet this month.</p>
          ) : (
            <p className="m-0 flex flex-wrap gap-x-5 gap-y-1 text-[15px]">
              {summary.bySource.map((s) => (
                <span key={s.source}>
                  {leadSourceLabel(s.source)} <b className="hud">{s.count}</b>
                </span>
              ))}
              {summary.topReferrer !== null && (
                <span>
                  Top referrer: {summary.topReferrer.name} <b className="hud">{summary.topReferrer.count}</b>
                </span>
              )}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
