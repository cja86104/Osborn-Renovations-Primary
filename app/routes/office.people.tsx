import { useEffect, useState } from "react";
import { data, Form, Link, useActionData, useNavigation } from "react-router";
import { z } from "zod";
import { InviteForm, type InviteValues } from "~/components/command/InviteForm";
import { PayInputs } from "~/components/command/PayFields";
import { Panel } from "~/components/command/Panel";
import { FormMessage } from "~/components/shell/AuthFrame";
import { EmptyState } from "~/components/shell/PageHeader";
import { Button } from "~/components/ui/button";
import { fieldClass } from "~/components/ui/input";
import { requireArea } from "~/lib/auth/area-guard.server";
import { InvitationError, inviteUser } from "~/lib/auth/invitations.server";
import { APP_ROLES, type AppRole, canInvite, roleLabel, STAFF_ROLES } from "~/lib/auth/roles";
import { formatDate, todayIn } from "~/lib/clock";
import { getCompanyPublic } from "~/lib/company.server";
import {
  addStaffMember,
  addStaffSchema,
  changeRole,
  inviteChoices,
  type InviteFieldErrors,
  inviteFormSchema,
  listHomeowners,
  listInvitationPay,
  listOpenInvitations,
  listStaff,
  listStaffPay,
  neverSignedIn,
  payFieldsSchema,
  PeopleError,
  revokeInvitation,
  roleRates,
  sendSignInEmail,
  setPersonStatus,
  setStaffPay,
} from "~/lib/people.server";
import { type Pay, payLine } from "~/lib/staff-pay";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/office.people";

export function meta() {
  return [{ title: "People · Command Center" }];
}

const TABS = ["staff", "homeowners", "invitations"] as const;
type Tab = (typeof TABS)[number];
const TAB_LABELS: Record<Tab, string> = { staff: "Staff", homeowners: "Homeowners", invitations: "Invitations" };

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
  const isOwner = session.user.role === "owner";
  const [staff, homeowners, invitations, choices, company, notSignedIn] = await Promise.all([
    listStaff(session),
    listHomeowners(session),
    listOpenInvitations(session, now),
    inviteChoices(session),
    getCompanyPublic(session.supabase),
    neverSignedIn(session),
  ]);
  // Dates are written on the server in the company's time zone, so the browser shows the same text.
  const timeZone = company?.timezone ?? "UTC";
  // Pay (0037) is read for owners only; office never receives it.
  const today = todayIn(now, timeZone);
  const [pay, rates, invitationPay] = isOwner
    ? await Promise.all([listStaffPay(session, today), roleRates(session, today), listInvitationPay(session)])
    : [new Map<string, Pay | null>(), new Map<AppRole, number>(), new Map<string, Pay>()];
  const payTextFor = (userId: string, role: AppRole) => (isOwner ? payLine(pay.get(userId) ?? null, roleLabel(role), rates.get(role) ?? null) : null);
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
      staff: staff.map((p) => {
        const current = isOwner ? (pay.get(p.userId) ?? null) : null;
        return {
          ...p,
          payText: payTextFor(p.userId, p.role),
          payType: current?.type ?? "",
          payAmount: current === null ? "" : (current.cents / 100).toFixed(2),
          neverSignedIn: notSignedIn.has(p.userId),
        };
      }),
      homeowners,
      invitations: invitations.map((i) => ({
        ...i,
        payText: (() => {
          const p = invitationPay.get(i.id);
          return p === undefined ? null : payLine(p, roleLabel(i.role), null);
        })(),
        sentLabel: formatDate(new Date(i.createdAt), timeZone),
        expiresLabel: formatDate(new Date(i.expiresAt), timeZone),
      })),
      choices,
      // Owners only: the role rates the Pay box names (empty for office, who never see the box).
      roleRateList: STAFF_ROLES.map((role) => ({ role, cents: isOwner ? (rates.get(role) ?? null) : null })),
    },
    { headers: session.headers },
  );
}

const rowSchema = z.discriminatedUnion("intent", [
  z.object({ intent: z.literal("revoke"), id: z.uuid() }),
  z.object({ intent: z.literal("role"), userId: z.uuid(), role: z.enum(STAFF_ROLES) }),
  z.object({ intent: z.literal("status"), userId: z.uuid(), status: z.enum(["active", "disabled"]) }),
  z.object({ intent: z.literal("pay"), userId: z.uuid(), payType: z.string().optional(), payAmount: z.string().optional() }),
  z.object({ intent: z.literal("pay-clear"), userId: z.uuid() }),
  z.object({ intent: z.literal("sign-in-email"), userId: z.uuid() }),
]);

type Result = {
  form: "invite" | "add" | "row";
  target?: string;
  ok?: string;
  error?: string;
  fieldErrors?: InviteFieldErrors;
  values?: InviteValues;
};

const FORM_FIELDS = ["email", "displayName", "role", "jobId", "subCompanyId", "payType", "payAmount"] as const;

/** The first message for each form field, in the order Zod reports them. */
function fieldErrorsOf(issues: readonly { path: readonly PropertyKey[]; message: string }[]): InviteFieldErrors {
  const errors: InviteFieldErrors = {};
  for (const issue of issues) {
    const key = FORM_FIELDS.find((f) => f === issue.path[0]);
    if (key !== undefined && errors[key] === undefined) errors[key] = issue.message;
  }
  return errors;
}

export async function action({ request }: Route.ActionArgs) {
  const session = await requireArea(request, "office");
  const raw = Object.fromEntries(await request.formData());
  const reply = (result: Result, status = 200) => data(result, { status, headers: session.headers });
  const text = (key: string) => (typeof raw[key] === "string" ? raw[key] : "");

  const values: InviteValues = {
    email: text("email"),
    displayName: text("displayName"),
    role: text("role"),
    jobId: text("jobId"),
    subCompanyId: text("subCompanyId"),
    payType: text("payType"),
    payAmount: text("payAmount"),
  };
  const isOwner = session.user.role === "owner";
  const staffRole = (role: string) => (STAFF_ROLES as readonly string[]).includes(role);

  if (raw.intent === "add-staff") {
    if (!isOwner) return reply({ form: "add", error: "Only an owner can add staff.", values }, 403);
    const parsed = addStaffSchema.safeParse(raw);
    if (!parsed.success) return reply({ form: "add", fieldErrors: fieldErrorsOf(parsed.error.issues), values }, 400);
    try {
      await addStaffMember(session, parsed.data);
    } catch (error) {
      if (error instanceof PeopleError) return reply({ form: "add", error: error.message, values }, 409);
      throw error;
    }
    return reply({ form: "add", ok: `Added ${parsed.data.displayName}. No email was sent.` });
  }

  if (raw.intent === "invite") {
    const parsed = inviteFormSchema.safeParse(raw);
    // The Pay box is the owner's, for staff roles; anything else posting pay fields has them ignored.
    const pay = isOwner && staffRole(text("role")) ? payFieldsSchema.safeParse(raw) : null;
    if (!parsed.success || pay?.success === false) {
      const fieldErrors = fieldErrorsOf([...(parsed.success ? [] : parsed.error.issues), ...(pay?.success === false ? pay.error.issues : [])]);
      return reply({ form: "invite", fieldErrors, values }, 400);
    }
    const input = parsed.data;
    if (!canInvite(session.user.role, input.role)) {
      return reply({ form: "invite", fieldErrors: { role: "You can't invite someone with this role." }, values }, 403);
    }
    try {
      await inviteUser(session, { ...input, pay: pay?.success === true ? pay.data.pay : null });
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
      case "pay": {
        if (!isOwner) return reply({ form: "row", target, error: "Only an owner can change pay." }, 403);
        const pay = payFieldsSchema.safeParse(input);
        if (!pay.success) return reply({ form: "row", target, fieldErrors: fieldErrorsOf(pay.error.issues), values }, 400);
        if (pay.data.pay === null) return reply({ form: "row", target, fieldErrors: { payType: "Choose how they're paid." }, values }, 400);
        await setStaffPay(session, input.userId, pay.data.pay);
        return reply({ form: "row", target, ok: "Pay saved." });
      }
      case "pay-clear":
        if (!isOwner) return reply({ form: "row", target, error: "Only an owner can change pay." }, 403);
        await setStaffPay(session, input.userId, null);
        return reply({ form: "row", target, ok: "Pay cleared." });
      case "sign-in-email": {
        const sent = await sendSignInEmail(session, input.userId);
        return reply({ form: "row", target, ok: `Sign-in email sent to ${sent.email}.` });
      }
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
  const { viewer, tab, preset, staff, homeowners, invitations, choices, roleRateList } = loaderData;
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const inviteFailed = result?.form === "invite" && result.ok === undefined;
  const addFailed = result?.form === "add" && result.ok === undefined;
  const [inviting, setInviting] = useState(preset !== null || inviteFailed);
  const [adding, setAdding] = useState(addFailed);
  // The staff row whose Edit pay box is open (one at a time).
  const [editingPay, setEditingPay] = useState<string | null>(null);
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
    if (result?.form === "add" && result.ok !== undefined) setAdding(false);
    if (result?.form === "row" && result.ok !== undefined) setEditingPay(null);
    // A pay save the server refused keeps that row's box open with its message; Cancel can still close it.
    if (result?.form === "row" && result.fieldErrors !== undefined && result.target !== undefined) setEditingPay(result.target);
  }, [result]);
  const payFailedFor = (userId: string) => result?.form === "row" && result.target === userId && result.fieldErrors !== undefined;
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
        {!inviting && !adding && (
          <div className="ml-auto flex flex-wrap gap-2">
            {isOwner && (
              <Button
                type="button"
                variant="secondary"
                className="border-accent"
                onClick={() => {
                  setAdding(true);
                }}
              >
                Add staff
              </Button>
            )}
            <Button
              type="button"
              onClick={() => {
                setInviting(true);
              }}
            >
              Invite someone
            </Button>
          </div>
        )}
      </div>

      {inviting && (
        <Panel title="Invite someone">
          <InviteForm
            mode="invite"
            inviterRole={viewer.role}
            roleRates={roleRateList}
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
      {adding && isOwner && (
        <Panel title="Add staff">
          <InviteForm
            mode="add"
            inviterRole={viewer.role}
            roleRates={roleRateList}
            jobs={choices.jobs}
            companies={[]}
            values={addFailed ? (result.values ?? {}) : {}}
            fieldErrors={addFailed ? result.fieldErrors : undefined}
            error={addFailed ? result.error : undefined}
            busy={busy}
            onCancel={() => {
              setAdding(false);
            }}
          />
        </Panel>
      )}
      {(result?.form === "invite" || result?.form === "add") && result.ok !== undefined && <FormMessage tone="info">{result.ok}</FormMessage>}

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
                    {(person.payText !== null || (isOwner && person.neverSignedIn)) && (
                      <div className="text-sm text-ink-muted">
                        {person.payText !== null && (
                          <>
                            Pay: <span className="tabular text-ink">{person.payText}</span>
                          </>
                        )}
                        {isOwner && person.neverSignedIn && person.status === "active" && (
                          <Form method="post" preventScrollReset className="inline">
                            <input type="hidden" name="intent" value="sign-in-email" />
                            <input type="hidden" name="userId" value={person.userId} />
                            {" · "}
                            <button
                              type="submit"
                              disabled={busy}
                              aria-label={`Send sign-in email to ${person.displayName}`}
                              className="cursor-pointer text-accent underline underline-offset-4 hover:decoration-2 disabled:opacity-60"
                            >
                              Send sign-in email
                            </button>
                          </Form>
                        )}
                      </div>
                    )}
                  </div>
                  {person.neverSignedIn && person.status === "active" && (
                    <span className="hud border border-accent px-2.5 py-1 text-[11px] font-bold tracking-[0.1em] text-accent uppercase">No sign-in yet</span>
                  )}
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
                  {isOwner && editingPay !== person.userId && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      aria-label={`Edit pay for ${person.displayName}`}
                      onClick={() => {
                        setEditingPay(person.userId);
                      }}
                    >
                      Edit pay
                    </Button>
                  )}
                </div>
                {isOwner && editingPay === person.userId && (
                  <div className="flex flex-col gap-3 border border-accent p-4">
                    <p className="hud m-0 text-[11px] font-bold tracking-[0.16em] text-accent uppercase">Edit pay · {person.displayName}</p>
                    <Form method="post" preventScrollReset className="flex flex-col gap-3">
                      <input type="hidden" name="intent" value="pay" />
                      <input type="hidden" name="userId" value={person.userId} />
                      <PayInputs
                        idPrefix={`pay-${person.userId}`}
                        payType={payFailedFor(person.userId) ? (result?.values?.payType ?? "") : person.payType}
                        payAmount={payFailedFor(person.userId) ? (result?.values?.payAmount ?? "") : person.payAmount}
                        errors={payFailedFor(person.userId) ? { payType: result?.fieldErrors?.payType, payAmount: result?.fieldErrors?.payAmount } : {}}
                        hint="A change starts today. Hours worked before today keep the old pay."
                      />
                      <div className="flex flex-wrap gap-2">
                        <Button type="submit" variant="accent" disabled={busy}>
                          Save pay
                        </Button>
                        <Button type="submit" variant="secondary" name="intent" value="pay-clear" disabled={busy}>
                          Clear pay (use the {roleLabel(person.role)} rate)
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => {
                            setEditingPay(null);
                          }}
                        >
                          Cancel
                        </Button>
                      </div>
                    </Form>
                  </div>
                )}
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
                      {inv.payText !== null && (
                        <span className="text-sm text-ink-muted">
                          Pay: <span className="tabular text-ink">{inv.payText}</span>
                        </span>
                      )}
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
