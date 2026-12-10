import { useState } from "react";
import { data, Form, Link, useActionData, useNavigation } from "react-router";
import { z } from "zod";
import { Panel } from "~/components/command/Panel";
import { TONE_CLASSES } from "~/components/command/StatusBadge";
import { SettingField } from "~/components/settings/SettingsParts";
import { FormMessage } from "~/components/shell/AuthFrame";
import { EmptyState } from "~/components/shell/PageHeader";
import { Button } from "~/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { requireArea } from "~/lib/auth/area-guard.server";
import { TRADE_PARTNER_STATUSES, type TradePartnerStatus, tradePartnerStatusLabel } from "~/lib/trade-partners";
import {
  addTradePartner,
  listTradePartners,
  setTradePartnerStatus,
  tradePartnerCounts,
  TradePartnerError,
} from "~/lib/trade-partners.server";
import { PeopleError, setPersonStatus } from "~/lib/people.server";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/office.trade-partners";

export function meta() {
  return [{ title: "Trade partners · Command Center" }];
}

const showParam = z.enum(TRADE_PARTNER_STATUSES).catch("active");

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  const show = showParam.parse(new URL(request.url).searchParams.get("show") ?? undefined);
  const [companies, counts] = await Promise.all([listTradePartners(session, show), tradePartnerCounts(session)]);
  return data({ show, companies, counts }, { headers: session.headers });
}

const intentSchema = z.discriminatedUnion("intent", [
  z.object({
    intent: z.literal("add"),
    name: z.string().trim().min(1, { error: "Give the company a name." }).max(160, { error: "Use 160 characters or fewer." }),
    trade: z
      .string()
      .trim()
      .max(80, { error: "Use 80 characters or fewer for the trade." })
      .transform((v) => (v === "" ? null : v)),
  }),
  z.object({ intent: z.literal("company-status"), companyId: z.uuid(), status: z.enum(TRADE_PARTNER_STATUSES) }),
  z.object({ intent: z.literal("person-status"), userId: z.uuid(), status: z.enum(["active", "disabled"]) }),
]);

type Result = { target: string; ok?: string; error?: string };

const DONE: Record<TradePartnerStatus, string> = {
  active: "Added back. Their people have access again.",
  inactive: "Marked not on a project.",
  removed: "Removed. Their people no longer have access.",
};

export async function action({ request }: Route.ActionArgs) {
  const session = await requireArea(request, "office");
  const form = Object.fromEntries(await request.formData());
  const reply = (result: Result, status = 200) => data(result, { status, headers: session.headers });
  const parsed = intentSchema.safeParse(form);
  const target = typeof form.companyId === "string" ? form.companyId : form.intent === "add" ? "add" : "list";
  if (!parsed.success) return reply({ target, error: parsed.error.issues[0]?.message ?? "Check the form." }, 400);
  const input = parsed.data;
  try {
    switch (input.intent) {
      case "add":
        await addTradePartner(session, { name: input.name, trade: input.trade });
        return reply({ target: "add", ok: `${input.name} added.` });
      case "company-status":
        await setTradePartnerStatus(session, input.companyId, input.status);
        return reply({ target: input.companyId, ok: DONE[input.status] });
      case "person-status":
        await setPersonStatus(session, input.userId, input.status);
        return reply({ target, ok: input.status === "disabled" ? "Disabled." : "Enabled." });
    }
  } catch (error) {
    if (error instanceof TradePartnerError || error instanceof PeopleError) return reply({ target, error: error.message }, 409);
    throw error;
  }
}

/** Company statuses reuse the job status palette (StatusBadge), always with the words. */
const STATUS_BADGE: Record<TradePartnerStatus, string> = {
  active: TONE_CLASSES.finishing.badge,
  inactive: TONE_CLASSES.done.badge,
  removed: TONE_CLASSES.hold.badge,
};

function StatusPill({ status }: { status: TradePartnerStatus }) {
  return (
    <span className={cn("hud inline-flex min-h-7 items-center rounded-sm border px-2.5 text-[11px] font-semibold", STATUS_BADGE[status])}>
      {tradePartnerStatusLabel(status)}
    </span>
  );
}

export default function TradePartners({ loaderData }: Route.ComponentProps) {
  const { show, companies, counts } = loaderData;
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const [adding, setAdding] = useState(result?.target === "add" && result.error !== undefined);
  const total = counts.active + counts.inactive + counts.removed;

  const message = (target: string) =>
    result?.target !== target ? null : result.error !== undefined ? (
      <FormMessage tone="error">{result.error}</FormMessage>
    ) : result.ok !== undefined ? (
      <FormMessage tone="info">{result.ok}</FormMessage>
    ) : null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line pb-3">
        <h1 className="m-0 font-heading text-3xl font-normal italic lg:text-4xl">Trade partners</h1>
        <span className="hud text-[11px] text-ink-muted">{total === 1 ? "1 company" : `${String(total)} companies`}</span>
        {!adding && (
          <Button
            type="button"
            className="ml-auto"
            onClick={() => {
              setAdding(true);
            }}
          >
            Add company
          </Button>
        )}
      </div>

      {adding && (
        <Panel title="Add a company">
          <Form method="post" className="flex flex-col gap-4">
            <input type="hidden" name="intent" value="add" />
            <SettingField id="company-name" label="Company name" htmlFor="name" isSet>
              <Input id="name" name="name" required maxLength={160} autoFocus />
            </SettingField>
            <SettingField id="company-trade" label="Trade" htmlFor="trade" isSet hint="For example: Plumbing, Electrical, Tile & finishes.">
              <Input id="trade" name="trade" maxLength={80} />
            </SettingField>
            {message("add")}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy}>
                Add company
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setAdding(false);
                }}
              >
                Cancel
              </Button>
            </div>
          </Form>
        </Panel>
      )}
      {!adding && message("add")}
      {/* A company that just moved to another filter has left this list; its message shows here instead. */}
      {result !== undefined && result.target !== "add" && !companies.some((c) => c.id === result.target) && message(result.target)}

      <nav aria-label="Show companies" className="flex flex-wrap gap-1.5">
        {TRADE_PARTNER_STATUSES.map((status) => (
          <Link
            key={status}
            to={status === "active" ? "?" : `?show=${status}`}
            aria-current={status === show ? "page" : undefined}
            className={cn(
              "hud inline-flex min-h-9 items-center border px-3 text-[11px] font-semibold",
              status === show ? "border-accent bg-accent/15 text-ink" : "border-line text-ink-muted hover:text-ink",
            )}
          >
            {tradePartnerStatusLabel(status)} <span className="tabular ml-1.5">{counts[status]}</span>
          </Link>
        ))}
      </nav>

      {companies.length === 0 ? (
        <EmptyState title={show === "active" ? "No active trade partners" : `Nothing under ${tradePartnerStatusLabel(show)}`}>
          {show === "active" ? "Add the companies you hire for plumbing, electrical and the other trades." : "Companies you move here appear in this list."}
        </EmptyState>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {companies.map((company) => (
            <li key={company.id}>
              <section aria-labelledby={`company-${company.id}`} className="panel-cut border border-line-strong bg-surface/90">
                <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                  <h2 id={`company-${company.id}`} className="m-0 font-heading text-2xl font-normal">
                    {company.name}
                  </h2>
                  {company.trade !== null && <span className="text-[15px] text-ink-muted">{company.trade}</span>}
                  <StatusPill status={company.status} />
                  <div className="ml-auto flex flex-wrap gap-2">
                    {company.status === "removed" ? (
                      <Form method="post" preventScrollReset>
                        <input type="hidden" name="intent" value="company-status" />
                        <input type="hidden" name="companyId" value={company.id} />
                        <input type="hidden" name="status" value="active" />
                        <Button type="submit" size="sm" disabled={busy}>
                          Add back
                        </Button>
                      </Form>
                    ) : (
                      <>
                        <Link
                          to={`/office/people?invite=1&role=sub&company=${company.id}`}
                          className="inline-flex min-h-9 items-center border border-line-strong px-3 text-[14px] font-medium text-ink hover:border-accent"
                        >
                          Invite person
                        </Link>
                        <Form method="post" preventScrollReset>
                          <input type="hidden" name="intent" value="company-status" />
                          <input type="hidden" name="companyId" value={company.id} />
                          <input type="hidden" name="status" value={company.status === "active" ? "inactive" : "active"} />
                          <Button type="submit" variant="secondary" size="sm" disabled={busy}>
                            {company.status === "active" ? "Mark not on a project" : "Mark active"}
                          </Button>
                        </Form>
                        <Dialog>
                          <DialogTrigger asChild>
                            <Button type="button" variant="danger" size="sm">
                              Remove
                            </Button>
                          </DialogTrigger>
                          <DialogContent>
                            <DialogTitle>Remove {company.name}?</DialogTitle>
                            <DialogDescription>
                              Everyone at {company.name} loses access right away. Add back restores their jobs.
                            </DialogDescription>
                            {/* A refusal shows inside the dialog, not behind it. */}
                            {result?.target === company.id && result.error !== undefined && (
                              <FormMessage tone="error">{result.error}</FormMessage>
                            )}
                            <DialogFooter>
                              <DialogClose asChild>
                                <Button type="button" variant="ghost">
                                  Keep
                                </Button>
                              </DialogClose>
                              <Form method="post" preventScrollReset>
                                <input type="hidden" name="intent" value="company-status" />
                                <input type="hidden" name="companyId" value={company.id} />
                                <input type="hidden" name="status" value="removed" />
                                <Button type="submit" variant="danger" disabled={busy}>
                                  Remove company
                                </Button>
                              </Form>
                            </DialogFooter>
                          </DialogContent>
                        </Dialog>
                      </>
                    )}
                  </div>
                </header>
                {message(company.id) !== null && <div className="px-4 pb-3">{message(company.id)}</div>}
                <ul className="m-0 list-none divide-y divide-line border-t border-line p-0">
                  {company.people.length === 0 ? (
                    <li className="px-4 py-3 text-[15px] text-ink-muted">No people yet.</li>
                  ) : (
                    company.people.map((person) => (
                      <li key={person.userId} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                        <div className="flex min-w-0 flex-1 flex-col">
                          <span className="text-[16px]">{person.displayName}</span>
                          {person.email !== null && <span className="text-sm text-ink-muted">{person.email}</span>}
                        </div>
                        {person.userStatus === "disabled" && <span className="hud text-[11px] text-ink-muted">Disabled</span>}
                        <Form method="post" preventScrollReset>
                          <input type="hidden" name="intent" value="person-status" />
                          <input type="hidden" name="companyId" value={company.id} />
                          <input type="hidden" name="userId" value={person.userId} />
                          <input type="hidden" name="status" value={person.userStatus === "active" ? "disabled" : "active"} />
                          <Button
                            type="submit"
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            aria-label={`${person.userStatus === "active" ? "Disable" : "Enable"} ${person.displayName}`}
                          >
                            {person.userStatus === "active" ? "Disable" : "Enable"}
                          </Button>
                        </Form>
                      </li>
                    ))
                  )}
                  <li className="flex flex-wrap gap-x-3 gap-y-1 px-4 py-2.5 text-[15px]">
                    <span className="hud w-14 shrink-0 text-[11px] leading-6 text-ink-muted">Jobs</span>
                    {company.jobs.length === 0 ? (
                      <span className="text-ink-muted">No current jobs</span>
                    ) : (
                      <span className="flex flex-wrap gap-x-3">
                        {company.jobs.map((job) => (
                          <Link key={job.id} to={`/office/jobs/${job.id}`} className="text-ink underline decoration-line-strong underline-offset-4 hover:decoration-accent">
                            {job.name}
                          </Link>
                        ))}
                      </span>
                    )}
                  </li>
                </ul>
              </section>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
