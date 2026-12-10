import { useEffect, useState } from "react";
import { data, Form, Link, useActionData, useNavigation } from "react-router";
import { z } from "zod";
import { InviteForm, type InviteValues } from "~/components/command/InviteForm";
import { Panel } from "~/components/command/Panel";
import { FormMessage } from "~/components/shell/AuthFrame";
import { EmptyState } from "~/components/shell/PageHeader";
import { Button } from "~/components/ui/button";
import { fieldClass } from "~/components/ui/input";
import { requireArea } from "~/lib/auth/area-guard.server";
import { InvitationError, inviteUser } from "~/lib/auth/invitations.server";
import { APP_ROLES, type AppRole, canInvite, roleLabel } from "~/lib/auth/roles";
import { formatDate } from "~/lib/clock";
import { getCompanyPublic } from "~/lib/company.server";
import {
  changeRole,
  inviteChoices,
  type InviteFieldErrors,
  inviteFormSchema,
  listHomeowners,
  listOpenInvitations,
  listStaff,
  PeopleError,
  revokeInvitation,
  setPersonStatus,
} from "~/lib/people.server";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/office.people";

export function meta() {
  return [{ title: "People · Command Center" }];
}

const TABS = ["staff", "homeowners", "invitations"] as const;
type Tab = (typeof TABS)[number];
const TAB_LABELS: Record<Tab, string> = { staff: "Staff", homeowners: "Homeowners", invitations: "Invitations" };
const STAFF_ROLES = ["owner", "office", "crew_lead", "crew"] as const;

const querySchema = z.object({
  tab: z.enum(TABS).catch("staff"),
  invite: z.literal("1").optional().catch(undefined),
  job: z.uuid().optional().catch(undefined),
  company: z.uuid().optional().catch(undefined),
  role: z.enum(APP_ROLES).optional().catch(undefined),
});

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  const query = querySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
  const now = new Date();
  const [staff, homeowners, invitations, choices, company] = await Promise.all([
    listStaff(session),
    listHomeowners(session),
    listOpenInvitations(session, now),
    inviteChoices(session),
    getCompanyPublic(session.supabase),
  ]);
  // Dates are written on the server in the company's time zone, so the browser shows the same text.
  const timeZone = company?.timezone ?? "UTC";
  // A preset role this person can't invite is dropped (the form would have no such option).
  const presetRole = query.role !== undefined && canInvite(session.user.role, query.role) ? query.role : undefined;
  // The panel's Invite on a Complete job presets a job the list leaves out: add it so the preset shows.
  if (query.job !== undefined && !choices.jobs.some((j) => j.id === query.job)) {
    const preset = await session.supabase.from("jobs").select("id, name").eq("id", query.job).maybeSingle();
    if (preset.error !== null) throw preset.error;
    if (preset.data !== null) choices.jobs = [...choices.jobs, preset.data].sort((a, b) => a.name.localeCompare(b.name));
  }
  return data(
    {
      viewer: { id: session.user.id, role: session.user.role },
      tab: query.tab,
      preset:
        query.invite === undefined
          ? null
          : {
              jobId: query.job ?? "",
              subCompanyId: query.company ?? "",
              role: presetRole ?? (query.company !== undefined && canInvite(session.user.role, "sub") ? "sub" : ""),
            },
      staff,
      homeowners,
      invitations: invitations.map((i) => ({
        ...i,
        sentLabel: formatDate(new Date(i.createdAt), timeZone),
        expiresLabel: formatDate(new Date(i.expiresAt), timeZone),
      })),
      choices,
    },
    { headers: session.headers },
  );
}

const rowSchema = z.discriminatedUnion("intent", [
  z.object({ intent: z.literal("revoke"), id: z.uuid() }),
  z.object({ intent: z.literal("role"), userId: z.uuid(), role: z.enum(STAFF_ROLES) }),
  z.object({ intent: z.literal("status"), userId: z.uuid(), status: z.enum(["active", "disabled"]) }),
]);

type Result = {
  form: "invite" | "row";
  target?: string;
  ok?: string;
  error?: string;
  fieldErrors?: InviteFieldErrors;
  values?: InviteValues;
};

export async function action({ request }: Route.ActionArgs) {
  const session = await requireArea(request, "office");
  const raw = Object.fromEntries(await request.formData());
  const reply = (result: Result, status = 200) => data(result, { status, headers: session.headers });
  const text = (key: string) => (typeof raw[key] === "string" ? raw[key] : "");

  if (raw.intent === "invite") {
    const values: InviteValues = {
      email: text("email"),
      displayName: text("displayName"),
      role: text("role"),
      jobId: text("jobId"),
      subCompanyId: text("subCompanyId"),
    };
    const parsed = inviteFormSchema.safeParse(raw);
    if (!parsed.success) {
      const fieldErrors: InviteFieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if ((key === "email" || key === "displayName" || key === "role" || key === "jobId" || key === "subCompanyId") && fieldErrors[key] === undefined) {
          fieldErrors[key] = issue.message;
        }
      }
      return reply({ form: "invite", fieldErrors, values }, 400);
    }
    const input = parsed.data;
    if (!canInvite(session.user.role, input.role)) {
      return reply({ form: "invite", fieldErrors: { role: "You can't invite someone with this role." }, values }, 403);
    }
    try {
      await inviteUser(session, input);
    } catch (error) {
      if (error instanceof InvitationError) {
        if (error.code === "42501") return reply({ form: "invite", fieldErrors: { role: "You can't invite someone with this role." }, values }, 403);
        return reply({ form: "invite", error: error.message, values }, 409);
      }
      throw error;
    }
    return reply({ form: "invite", ok: `Invitation sent to ${input.email}.` });
  }

  const parsed = rowSchema.safeParse(raw);
  const target = typeof raw.id === "string" ? raw.id : typeof raw.userId === "string" ? raw.userId : undefined;
  if (!parsed.success) return reply({ form: "row", target, error: "Something went wrong. Please try again." }, 400);
  const input = parsed.data;
  try {
    switch (input.intent) {
      case "revoke":
        await revokeInvitation(session, input.id);
        return reply({ form: "row", target, ok: "Invitation revoked." });
      case "role":
        await changeRole(session, input.userId, input.role);
        return reply({ form: "row", target, ok: `Role changed to ${roleLabel(input.role)}.` });
      case "status":
        await setPersonStatus(session, input.userId, input.status);
        return reply({ form: "row", target, ok: input.status === "disabled" ? "Disabled." : "Enabled." });
    }
  } catch (error) {
    if (error instanceof PeopleError) return reply({ form: "row", target, error: error.message }, 409);
    throw error;
  }
}

function StatusText({ status }: { status: "active" | "disabled" }) {
  return status === "disabled" ? <span className="hud text-[11px] text-ink-muted">Disabled</span> : null;
}

export default function People({ loaderData }: Route.ComponentProps) {
  const { viewer, tab, preset, staff, homeowners, invitations, choices } = loaderData;
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const inviteFailed = result?.form === "invite" && result.ok === undefined;
  const [inviting, setInviting] = useState(preset !== null || inviteFailed);
  const isOwner = viewer.role === "owner";
  /**
   * set_user_status (0010): office can change everyone but owner and office accounts (crew leads, crew, homeowners,
   * trade partners); the owner anyone, as long as an active owner remains. On the Staff tab that leaves office
   * crew leads and crew.
   */
  const mayChangeStatus = (role: AppRole) => isOwner || (role !== "owner" && role !== "office");
  // A sent invitation closes the form, so the next one starts empty and a second click can't send a duplicate.
  useEffect(() => {
    if (result?.form === "invite" && result.ok !== undefined) setInviting(false);
  }, [result]);
  const rowMessage = (target: string) =>
    result?.form !== "row" || result.target !== target ? null : result.error !== undefined ? (
      <FormMessage tone="error">{result.error}</FormMessage>
    ) : result.ok !== undefined ? (
      <FormMessage tone="info">{result.ok}</FormMessage>
    ) : null;
  const statusButton = (userId: string, name: string, status: "active" | "disabled") => (
    <Form method="post" preventScrollReset>
      <input type="hidden" name="intent" value="status" />
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="status" value={status === "active" ? "disabled" : "active"} />
      <Button type="submit" variant="ghost" size="sm" disabled={busy} aria-label={`${status === "active" ? "Disable" : "Enable"} ${name}`}>
        {status === "active" ? "Disable" : "Enable"}
      </Button>
    </Form>
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line pb-3">
        <h1 className="m-0 font-heading text-3xl font-normal italic lg:text-4xl">People</h1>
        {!inviting && (
          <Button
            type="button"
            className="ml-auto"
            onClick={() => {
              setInviting(true);
            }}
          >
            Invite someone
          </Button>
        )}
      </div>

      {inviting && (
        <Panel title="Invite someone">
          <InviteForm
            inviterRole={viewer.role}
            jobs={choices.jobs}
            companies={choices.companies}
            values={inviteFailed ? (result.values ?? {}) : (preset ?? {})}
            fieldErrors={inviteFailed ? result.fieldErrors : undefined}
            error={inviteFailed ? result.error : undefined}
            busy={busy}
            onCancel={() => {
              setInviting(false);
            }}
          />
        </Panel>
      )}
      {result?.form === "invite" && result.ok !== undefined && <FormMessage tone="info">{result.ok}</FormMessage>}

      <nav aria-label="People lists" className="flex flex-wrap gap-1.5">
        {TABS.map((t) => (
          <Link
            key={t}
            to={t === "staff" ? "?" : `?tab=${t}`}
            aria-current={t === tab ? "page" : undefined}
            className={cn(
              "hud inline-flex min-h-9 items-center border px-3 text-[11px] font-semibold",
              t === tab ? "border-accent bg-accent/15 text-ink" : "border-line text-ink-muted hover:text-ink",
            )}
          >
            {TAB_LABELS[t]}{" "}
            <span className="tabular ml-1.5">{t === "staff" ? staff.length : t === "homeowners" ? homeowners.length : invitations.length}</span>
          </Link>
        ))}
      </nav>

      {tab === "staff" && (
        <Panel title="Staff" headingLevel={2} bodyClassName="p-0">
          <ul className="m-0 list-none divide-y divide-line p-0">
            {staff.map((person) => (
              <li key={person.userId} className="flex flex-col gap-2 px-4 py-3">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="text-[16px]">
                      {person.displayName}
                      {person.userId === viewer.id && <span className="text-ink-muted"> (you)</span>}
                    </span>
                    {person.email !== null && <span className="text-sm text-ink-muted">{person.email}</span>}
                  </div>
                  <StatusText status={person.status} />
                  {isOwner ? (
                    <Form method="post" preventScrollReset className="flex items-center gap-2">
                      <input type="hidden" name="intent" value="role" />
                      <input type="hidden" name="userId" value={person.userId} />
                      <label htmlFor={`role-${person.userId}`} className="sr-only">
                        Role for {person.displayName}
                      </label>
                      <select id={`role-${person.userId}`} name="role" defaultValue={person.role} className={cn(fieldClass, "h-9 w-36 text-sm")}>
                        {STAFF_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {roleLabel(r)}
                          </option>
                        ))}
                      </select>
                      <Button type="submit" variant="secondary" size="sm" disabled={busy} aria-label={`Save role for ${person.displayName}`}>
                        Save
                      </Button>
                    </Form>
                  ) : (
                    <span className="hud w-28 text-[11px] text-ink-muted">{roleLabel(person.role)}</span>
                  )}
                  {mayChangeStatus(person.role) && person.userId !== viewer.id && statusButton(person.userId, person.displayName, person.status)}
                </div>
                {rowMessage(person.userId)}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {tab === "homeowners" && (
        <Panel title="Homeowners" headingLevel={2} bodyClassName="p-0">
          {homeowners.length === 0 ? (
            <div className="p-4">
              <EmptyState title="No homeowners yet">Invite a homeowner to their job and they appear here once they accept.</EmptyState>
            </div>
          ) : (
            <ul className="m-0 list-none divide-y divide-line p-0">
              {homeowners.map((person) => (
                <li key={person.userId} className="flex flex-col gap-2 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="text-[16px]">{person.displayName}</span>
                      {person.email !== null && <span className="text-sm text-ink-muted">{person.email}</span>}
                      {person.jobs.length > 0 && (
                        <span className="flex flex-wrap gap-x-3 text-sm">
                          {person.jobs.map((job) => (
                            <Link key={job.id} to={`/office/jobs/${job.id}`} className="text-ink underline decoration-line-strong underline-offset-4 hover:decoration-accent">
                              {job.name}
                            </Link>
                          ))}
                        </span>
                      )}
                    </div>
                    <StatusText status={person.status} />
                    {mayChangeStatus("homeowner") && statusButton(person.userId, person.displayName, person.status)}
                  </div>
                  {rowMessage(person.userId)}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}

      {tab === "invitations" && (
        <Panel title="Open invitations" headingLevel={2} bodyClassName="p-0">
          {invitations.length === 0 ? (
            <div className="p-4">
              <EmptyState title="No open invitations">Invitations you send wait here until they're accepted.</EmptyState>
            </div>
          ) : (
            <ul className="m-0 list-none divide-y divide-line p-0">
              {invitations.map((inv) => (
                <li key={inv.id} className="flex flex-col gap-2 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="text-[16px]">
                        {inv.displayName} <span className="text-ink-muted">· {roleLabel(inv.role)}</span>
                      </span>
                      <span className="text-sm text-ink-muted">{inv.email}</span>
                      <span className="text-sm text-ink-muted">
                        {[inv.companyName, inv.jobName].filter((v) => v !== null).join(" · ")}
                        {inv.companyName !== null || inv.jobName !== null ? " · " : ""}sent {inv.sentLabel} · expires {inv.expiresLabel}
                      </span>
                    </div>
                    <span className="hud text-[11px] text-accent">Sent</span>
                    {(isOwner || (inv.role !== "owner" && inv.role !== "office")) && (
                      <Form method="post" preventScrollReset>
                        <input type="hidden" name="intent" value="revoke" />
                        <input type="hidden" name="id" value={inv.id} />
                        <Button type="submit" variant="ghost" size="sm" disabled={busy} aria-label={`Revoke invitation for ${inv.email}`}>
                          Revoke
                        </Button>
                      </Form>
                    )}
                  </div>
                  {rowMessage(inv.id)}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      )}
      {/* A revoked invitation leaves the list; its message shows here instead. */}
      {result?.form === "row" && result.target !== undefined && !invitations.some((i) => i.id === result.target) && !staff.some((p) => p.userId === result.target) && !homeowners.some((p) => p.userId === result.target) && (
        <FormMessage tone={result.error !== undefined ? "error" : "info"}>{result.error ?? result.ok}</FormMessage>
      )}
    </div>
  );
}
