import { data, Form, useActionData, useNavigation } from "react-router";
import { z } from "zod";
import { Panel } from "~/components/command/Panel";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { Switch } from "~/components/ui/switch";
import { ORG_ROLES } from "~/lib/auth/roles";
import { requireRole } from "~/lib/auth/session.server";
import { getCompanySettings, notificationDefaultsSchema } from "~/lib/company.server";
import { NOTIFICATION_KINDS } from "~/lib/notification-kinds";
import type { Route } from "./+types/office.settings.notifications";

/** The stored defaults; anything missing or malformed counts as on (matching personal preferences). */
const storedDefaults = z.record(z.string(), z.object({ inApp: z.boolean(), email: z.boolean() }).partial());

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireRole(request, ORG_ROLES);
  const settings = await getCompanySettings(session);
  const parsed = storedDefaults.safeParse(settings.notification_defaults);
  const stored = parsed.success ? parsed.data : {};
  return data(
    {
      canEdit: session.user.role === "owner",
      kinds: NOTIFICATION_KINDS.map((k) => ({
        kind: k.kind,
        label: k.label,
        inApp: stored[k.kind]?.inApp ?? true,
        email: stored[k.kind]?.email ?? true,
      })),
    },
    { headers: session.headers },
  );
}

type Result = { ok?: string; error?: string };

export async function action({ request }: Route.ActionArgs) {
  const session = await requireRole(request, ["owner"]);
  const form = await request.formData();
  const reply = (result: Result, status = 200) => data(result, { status, headers: session.headers });
  const fields: Record<string, string | null> = {};
  for (const k of NOTIFICATION_KINDS) {
    for (const channel of ["inApp", "email"] as const) {
      const value = form.get(`${k.kind}.${channel}`);
      fields[`${k.kind}.${channel}`] = typeof value === "string" ? value : null;
    }
  }
  const parsed = notificationDefaultsSchema.safeParse(fields);
  if (!parsed.success) return reply({ error: "Check the switches and try again." }, 400);
  const { data: saved, error } = await session.supabase
    .from("company_settings")
    .update({ notification_defaults: parsed.data, updated_by: session.user.id })
    .eq("id", true)
    .select("id");
  if (error !== null) throw error;
  // Success only when the company row actually changed.
  if (saved.length !== 1) return reply({ error: "Nothing was saved. Reload the page and try again." }, 409);
  return reply({ ok: "Notification defaults saved." });
}

export default function NotificationDefaults({ loaderData }: Route.ComponentProps) {
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const { canEdit, kinds } = loaderData;
  return (
    <Panel title="Notification defaults" className="max-w-3xl">
      <Form method="post" className="flex flex-col gap-4">
        <p className="m-0 text-[15px] text-ink-muted">What new people get until they choose their own settings.</p>
        <div className="overflow-hidden rounded-md border border-line">
          <div className="hud grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] items-center gap-2 border-b border-line px-4 py-2 text-[11px] text-ink-muted">
            <span>Activity</span>
            <span className="text-center">In app</span>
            <span className="text-center">Email</span>
          </div>
          {kinds.map((k) => (
            <div key={k.kind} className="grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] items-center gap-2 px-4 py-3">
              <span className="text-[15px]">{k.label}</span>
              <span className="flex justify-center">
                <Switch name={`${k.kind}.inApp`} defaultChecked={k.inApp} disabled={!canEdit} aria-label={`${k.label}: in app`} />
              </span>
              <span className="flex justify-center">
                <Switch name={`${k.kind}.email`} defaultChecked={k.email} disabled={!canEdit} aria-label={`${k.label}: email`} />
              </span>
            </div>
          ))}
        </div>
        {result?.error !== undefined && <FormMessage tone="error">{result.error}</FormMessage>}
        {result?.ok !== undefined && <FormMessage tone="info">{result.ok}</FormMessage>}
        {canEdit && (
          <Button type="submit" className="self-start" disabled={navigation.state !== "idle"}>
            {navigation.state !== "idle" ? "Saving…" : "Save defaults"}
          </Button>
        )}
      </Form>
    </Panel>
  );
}
