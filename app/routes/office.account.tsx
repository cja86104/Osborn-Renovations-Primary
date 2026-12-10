import { data, Form, useActionData, useNavigation } from "react-router";
import { z } from "zod";
import { Panel } from "~/components/command/Panel";
import { SignOutButton } from "~/components/shell/SignOutButton";
import { FormMessage } from "~/components/shell/AuthFrame";
import { PageHeader } from "~/components/shell/PageHeader";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { PasswordInput } from "~/components/ui/password-input";
import { Label } from "~/components/ui/label";
import { Switch } from "~/components/ui/switch";
import { roleLabel, STAFF_ROLES } from "~/lib/auth/roles";
import { requireUser, type RequiredSession } from "~/lib/auth/session.server";
import { notificationKindsFor } from "~/lib/notification-kinds";
import type { Route } from "./+types/office.account";

export function meta() {
  return [{ title: "Your account" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireUser(request);
  // The database resolves each choice the same way delivery does: personal, then company default, then on.
  const available = notificationKindsFor(session.user.role);
  const { data: prefs, error } = await session.supabase.rpc("my_notification_prefs", { p_kinds: available.map((k) => k.kind) });
  if (error !== null) throw error;
  const kinds = available.map((k) => {
    const resolved = prefs.find((p) => p.kind === k.kind);
    if (resolved === undefined) throw new Error(`No notification preference resolved for ${k.kind}`);
    return { kind: k.kind, label: k.label, inApp: resolved.in_app, email: resolved.email };
  });
  return data(
    {
      displayName: session.user.displayName,
      email: session.user.email,
      roleLabel: roleLabel(session.user.role),
      canSetPassword: (STAFF_ROLES as readonly string[]).includes(session.user.role),
      kinds,
    },
    { headers: session.headers },
  );
}

type Result = { form: "name" | "password" | "prefs"; ok?: true; error?: string };

const nameSchema = z.object({ displayName: z.string().trim().min(1, "Enter your name.").max(120) });
const passwordSchema = z
  .object({ password: z.string().min(10, "Use at least 10 characters.").max(200), confirm: z.string() })
  .refine((v) => v.password === v.confirm, { error: "The passwords don't match.", path: ["confirm"] });

async function savePreference(session: RequiredSession, kind: string, inApp: boolean, email: boolean) {
  const updated = await session.supabase
    .from("notification_prefs")
    .update({ in_app: inApp, email })
    .eq("user_id", session.user.id)
    .eq("kind", kind)
    .select("kind");
  if (updated.error !== null) throw updated.error;
  if (updated.data.length === 0) {
    const inserted = await session.supabase
      .from("notification_prefs")
      .insert({ user_id: session.user.id, kind, in_app: inApp, email });
    if (inserted.error !== null) throw inserted.error;
  }
}

export async function action({ request }: Route.ActionArgs) {
  const session = await requireUser(request);
  const form = await request.formData();
  const intent = form.get("intent");
  const reply = (result: Result, status = 200) => data(result, { status, headers: session.headers });

  if (intent === "name") {
    const parsed = nameSchema.safeParse({ displayName: form.get("displayName") });
    if (!parsed.success) return reply({ form: "name", error: parsed.error.issues[0]?.message ?? "Check your name." }, 400);
    const { data: saved, error } = await session.supabase
      .from("profiles")
      .update({ display_name: parsed.data.displayName })
      .eq("id", session.user.id)
      .select("id");
    if (error !== null) throw error;
    // Success only when the profile actually changed.
    if (saved.length !== 1) return reply({ form: "name", error: "Nothing was saved. Reload the page and try again." }, 409);
    return reply({ form: "name", ok: true });
  }

  if (intent === "password") {
    if (!(STAFF_ROLES as readonly string[]).includes(session.user.role)) {
      return reply({ form: "password", error: "Your account signs in with email links." }, 403);
    }
    const parsed = passwordSchema.safeParse({ password: form.get("password"), confirm: form.get("confirm") });
    if (!parsed.success) return reply({ form: "password", error: parsed.error.issues[0]?.message ?? "Check the password." }, 400);
    const { error } = await session.supabase.auth.updateUser({ password: parsed.data.password });
    if (error !== null) {
      return reply({ form: "password", error: error.status === 422 ? error.message : "The password couldn't be saved. Try again." }, 400);
    }
    return reply({ form: "password", ok: true });
  }

  if (intent === "prefs") {
    for (const k of notificationKindsFor(session.user.role)) {
      await savePreference(session, k.kind, form.get(`${k.kind}.inApp`) === "on", form.get(`${k.kind}.email`) === "on");
    }
    return reply({ form: "prefs", ok: true });
  }

  return reply({ form: "name", error: "Something went wrong. Please try again." }, 400);
}

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <Panel title={title} bodyClassName="flex flex-col gap-4">
      {description !== undefined && <p className="m-0 text-[15px] text-ink-muted">{description}</p>}
      <div className="flex max-w-xl flex-col gap-4">{children}</div>
    </Panel>
  );
}

export default function Account({ loaderData }: Route.ComponentProps) {
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const busy = (intent: string) => navigation.state !== "idle" && navigation.formData?.get("intent") === intent;
  const messageFor = (form: Result["form"], success: string) =>
    result?.form !== form ? null : result.error !== undefined ? (
      <FormMessage tone="error">{result.error}</FormMessage>
    ) : (
      <FormMessage tone="info">{success}</FormMessage>
    );

  return (
    <>
      <PageHeader title="Your account" description={`${loaderData.roleLabel} · ${loaderData.email}`} />
      <div className="flex flex-col gap-5">

        <Section title="Name" description="How you appear to the office, crews and homeowners.">
          <Form method="post" className="flex flex-col gap-4">
            <input type="hidden" name="intent" value="name" />
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="displayName">Your name</Label>
              <Input id="displayName" name="displayName" defaultValue={loaderData.displayName} autoComplete="name" required maxLength={120} />
            </div>
            {messageFor("name", "Saved.")}
            <Button type="submit" className="self-start" disabled={busy("name")}>
              {busy("name") ? "Saving…" : "Save name"}
            </Button>
          </Form>
        </Section>

        {loaderData.canSetPassword && (
          <Section title="Password" description="Optional. You can always sign in with an email link instead.">
            <Form method="post" className="flex flex-col gap-4">
              <input type="hidden" name="intent" value="password" />
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="password">New password</Label>
                <PasswordInput id="password" name="password" autoComplete="new-password" minLength={10} required />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="confirm">Type it again</Label>
                <PasswordInput id="confirm" name="confirm" autoComplete="new-password" minLength={10} required />
              </div>
              {messageFor("password", "Password saved.")}
              <Button type="submit" className="self-start" disabled={busy("password")}>
                {busy("password") ? "Saving…" : "Set password"}
              </Button>
            </Form>
          </Section>
        )}

        <Section title="Notifications" description="Choose how you hear about new activity.">
          <Form method="post" className="flex flex-col gap-4">
            <input type="hidden" name="intent" value="prefs" />
            <div className="overflow-hidden rounded-lg border border-line bg-surface">
              <div className="grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem_4.5rem] items-center gap-2 border-b border-line px-4 py-2 text-sm text-ink-muted">
                <span>Activity</span>
                <span className="text-center">In app</span>
                <span className="text-center">Email</span>
                <span className="text-center">Text</span>
              </div>
              {loaderData.kinds.map((k) => (
                <div key={k.kind} className="grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem_4.5rem] items-center gap-2 px-4 py-3">
                  <span className="text-[15px]">{k.label}</span>
                  <span className="flex justify-center">
                    <Switch name={`${k.kind}.inApp`} defaultChecked={k.inApp} aria-label={`${k.label}: in app`} />
                  </span>
                  <span className="flex justify-center">
                    <Switch name={`${k.kind}.email`} defaultChecked={k.email} aria-label={`${k.label}: email`} />
                  </span>
                  <span className="flex justify-center">
                    <Switch disabled aria-label={`${k.label}: text message (not available yet)`} />
                  </span>
                </div>
              ))}
            </div>
            <p className="text-sm text-ink-muted">Text messages aren't available yet.</p>
            {messageFor("prefs", "Preferences saved.")}
            <Button type="submit" className="self-start" disabled={busy("prefs")}>
              {busy("prefs") ? "Saving…" : "Save preferences"}
            </Button>
          </Form>
        </Section>

        <Section title="Sign out" description="Sign out of this device.">
          <SignOutButton className="inline-flex h-12 items-center self-start rounded-md border border-line-strong bg-surface px-5 text-[15px] font-medium text-ink hover:bg-paper-deep" />
        </Section>
      </div>
    </>
  );
}
