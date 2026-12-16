import { data, Form, useActionData, useNavigation } from "react-router";
import { Panel } from "~/components/command/Panel";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { fieldClass, Input } from "~/components/ui/input";
import { Switch } from "~/components/ui/switch";
import { cn } from "~/lib/utils";
import { requireArea } from "~/lib/auth/area-guard.server";
import { getLeadSettings, LeadActionError, parseLeadSettings, saveLeadSettings } from "~/lib/leads.server";
import { PRICE_VIEW_LABELS, PRICE_VIEWS } from "~/lib/proposals";
import type { Route } from "./+types/office.settings.leads";

export function meta() {
  return [{ title: "Leads · Company settings" }];
}

/**
 * Settings · Leads (locked mockup Settings, spec §7.7): reminder waits and homeowner messages; since Phase 3B the
 * proposal defaults (locked mockup Panels): what homeowners are shown and when proposals expire. Owner and office edit.
 */
export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  return data({ settings: await getLeadSettings(session) }, { headers: session.headers });
}

export async function action({ request }: Route.ActionArgs) {
  const session = await requireArea(request, "office");
  const parsed = parseLeadSettings(Object.fromEntries(await request.formData()));
  if (!parsed.ok) return data({ error: parsed.error, ok: null }, { status: 400, headers: session.headers });
  try {
    const { released, failed } = await saveLeadSettings(session, parsed.data);
    const ok =
      released === 0 ? "Saved." : `Saved. ${released === 1 ? "1 held homeowner invite was" : `${String(released)} held homeowner invites were`} sent.`;
    // Invites that couldn't be sent are named one by one; each stays held and can be sent from its lead.
    const error = failed.length === 0 ? null : failed.map((f) => `${f.name}: ${f.message}`).join(" · ");
    return data({ error, ok }, { headers: session.headers });
  } catch (error) {
    if (error instanceof LeadActionError) return data({ error: error.message, ok: null }, { status: 409, headers: session.headers });
    throw error;
  }
}

const WAITS = [
  { name: "wait_new", label: "New", note: null },
  { name: "wait_contacted", label: "Contacted", note: null },
  { name: "wait_site_visit", label: "Site visit", note: "counted from the visit" },
  { name: "wait_estimating", label: "Estimating", note: null },
  { name: "wait_proposal_sent", label: "Proposal sent", note: null },
] as const;

export default function LeadSettings({ loaderData }: Route.ComponentProps) {
  const { settings } = loaderData;
  const result = useActionData<typeof action>();
  const busy = useNavigation().state === "submitting";
  return (
    <Form method="post" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start gap-4">
        <Panel title="Remind the owner when a lead sits" className="min-w-0 flex-[1.3_1_22rem]">
          <p className="m-0 mb-2 text-[13px] text-ink-muted">
            An in-app reminder goes to the lead&apos;s owner once it has been in a stage this long with no step done.
          </p>
          <ul className="m-0 list-none divide-y divide-line p-0">
            {WAITS.map((w) => (
              <li key={w.name} className="flex items-center gap-3 py-2.5 text-[15px]">
                <label htmlFor={w.name} className="flex-1">
                  {w.label}
                  {w.note !== null && <span className="text-[13px] text-ink-muted"> · {w.note}</span>}
                </label>
                <Input id={w.name} name={w.name} type="number" min={1} max={60} defaultValue={settings[w.name]} className="hud w-20 text-right" />
                <span className="w-10 text-ink-muted">{settings[w.name] === 1 ? "day" : "days"}</span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Messages to homeowners" className="min-w-0 flex-[1_1_18rem]">
          <div className="flex items-center gap-3">
            <label htmlFor="homeowner_messages_enabled" className="flex-1 text-[15px]">
              Visit confirmations, day-before reminders and a nudge on unanswered proposals
            </label>
            <Switch id="homeowner_messages_enabled" name="homeowner_messages_enabled" value="on" defaultChecked={settings.homeowner_messages_enabled} />
          </div>
          <div className="mt-3 flex items-center gap-3 text-[15px]">
            <label htmlFor="proposal_nudge_days" className="flex-1">
              Nudge after a proposal goes unanswered for
            </label>
            <Input id="proposal_nudge_days" name="proposal_nudge_days" type="number" min={1} max={60} defaultValue={settings.proposal_nudge_days} className="hud w-20 text-right" />
            <span className="w-10 text-ink-muted">days</span>
          </div>
          <p className="m-0 mt-3 text-[13px] text-ink-muted">
            Keep this off until the sending address is approved and set up. Turning it on also sends any held homeowner invites.
          </p>
        </Panel>
        <Panel title="Proposals" className="min-w-0 flex-[1_1_18rem]">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="proposal_price_view" className="hud text-[10px] text-ink-muted">
              Show homeowners
            </label>
            <select id="proposal_price_view" name="proposal_price_view" defaultValue={settings.proposal_price_view} className={cn(fieldClass, "min-h-11")}>
              {PRICE_VIEWS.map((v) => (
                <option key={v} value={v}>
                  {PRICE_VIEW_LABELS[v]}
                </option>
              ))}
            </select>
            <span className="text-[12px] text-ink-muted">The default on Send. Each proposal can change it.</span>
          </div>
          <div className="mt-3 flex flex-col gap-1.5">
            <label htmlFor="proposal_expiry_days" className="hud text-[10px] text-ink-muted">
              Proposals expire after
            </label>
            <div className="flex items-center gap-2 text-[15px]">
              <Input id="proposal_expiry_days" name="proposal_expiry_days" type="number" min={1} max={180} defaultValue={settings.proposal_expiry_days} className="hud w-20 text-right" />
              <span>days</span>
            </div>
          </div>
        </Panel>
      </div>
      {result?.ok !== undefined && result.ok !== null && <FormMessage tone="info">{result.ok}</FormMessage>}
      {result?.error !== undefined && result.error !== null && (
        <FormMessage tone="error">{result.ok === null ? result.error : `Some held invites couldn't be sent. ${result.error}`}</FormMessage>
      )}
      <div className="flex justify-end">
        <Button type="submit" variant="accent" className="panel-cut min-h-11 px-6" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </Button>
      </div>
    </Form>
  );
}
