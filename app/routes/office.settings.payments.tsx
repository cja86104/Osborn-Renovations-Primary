import { data, Form, useActionData, useNavigation } from "react-router";
import { Panel } from "~/components/command/Panel";
import { SettingField, SettingValue } from "~/components/settings/SettingsParts";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { ORG_ROLES } from "~/lib/auth/roles";
import { requireRole } from "~/lib/auth/session.server";
import { getPaymentSettings, InvoiceError, paymentSettingsSchema, savePaymentSettings } from "~/lib/invoices.server";
import { formatCents } from "~/lib/money";
import type { Route } from "./+types/office.settings.payments";

export function meta() {
  return [{ title: "Payments · Company settings" }];
}

/** Settings · Payments (Phase 5A spec §5; locked mockup Settings): the owner edits, office reads. */
export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireRole(request, ORG_ROLES);
  return data({ canEdit: session.user.role === "owner", settings: await getPaymentSettings(session) }, { headers: session.headers });
}

type Result = { ok?: string; error?: string };

export async function action({ request }: Route.ActionArgs) {
  const session = await requireRole(request, ["owner"]);
  const reply = (result: Result, status = 200) => data(result, { status, headers: session.headers });
  const parsed = paymentSettingsSchema.safeParse(Object.fromEntries(await request.formData()));
  if (!parsed.success) return reply({ error: parsed.error.issues[0]?.message ?? "Check the form." }, 400);
  try {
    await savePaymentSettings(session, parsed.data);
    return reply({ ok: "Payment settings saved." });
  } catch (error) {
    if (error instanceof InvoiceError) return reply({ error: error.message }, 409);
    throw error;
  }
}

const CHOICES = [
  { value: "hold", label: "Hold it for review", hint: "The invoice is made and waits for owner or office to send it." },
  { value: "auto", label: "Send it automatically", hint: "The homeowners get it as soon as the contract is signed, the date comes or a stage is reached." },
] as const;

export default function PaymentSettings({ loaderData }: Route.ComponentProps) {
  const { canEdit, settings } = loaderData;
  const result = useActionData<typeof action>();
  const busy = useNavigation().state !== "idle";
  const chosen = settings.sendAutomatically ? "auto" : "hold";
  const limit = settings.cardLimitCents === null ? null : formatCents(settings.cardLimitCents);
  return (
    <div className="flex flex-wrap items-start gap-5">
      <Panel title="Payments" className="min-w-0 flex-[999_1_24rem]">
        {canEdit ? (
          <Form method="post" className="flex flex-col gap-6">
            <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
              <legend className="mb-2 p-0 font-heading text-xl">When a payment comes due</legend>
              {CHOICES.map((c) => (
                <label key={c.value} className="flex cursor-pointer items-start gap-3 border border-line p-3.5 has-checked:border-accent has-checked:bg-accent/10">
                  <input type="radio" name="when" value={c.value} defaultChecked={c.value === chosen} aria-describedby={`when-${c.value}`} aria-label={c.label} className="mt-0.5 size-5 shrink-0 accent-accent" />
                  <span className="flex flex-col gap-1">
                    <span className="text-base font-semibold">{c.label}</span>
                    <span id={`when-${c.value}`} className="text-sm text-ink-muted">
                      {c.hint}
                    </span>
                  </span>
                </label>
              ))}
            </fieldset>
            <SettingField id="card-limit" label="Largest payment by card" htmlFor="cardLimit" isSet={limit !== null} hint="Above this, homeowners pay by bank transfer, check or cash. Leave it empty to take no cards.">
              <Input id="cardLimit" name="cardLimit" inputMode="decimal" autoComplete="off" defaultValue={limit ?? ""} className="tabular max-w-52 font-hud" />
            </SettingField>
            {result?.error !== undefined && <FormMessage tone="error">{result.error}</FormMessage>}
            {result?.ok !== undefined && <FormMessage tone="info">{result.ok}</FormMessage>}
            <Button type="submit" variant="accent" className="panel-cut min-h-12 self-start px-5 font-semibold" disabled={busy}>
              {busy ? "Saving…" : "Save payment settings"}
            </Button>
          </Form>
        ) : (
          <dl className="m-0 flex flex-col gap-4">
            <SettingValue id="when" label="When a payment comes due" value={CHOICES.find((c) => c.value === chosen)?.label ?? null} />
            <SettingValue id="card-limit" label="Largest payment by card" value={limit ?? "No card payments"} />
          </dl>
        )}
      </Panel>
      <Panel title="Stripe" aside={<span className="hud bg-danger px-1.5 py-0.5 text-[10px] text-paper">Not connected</span>} className="max-w-md min-w-0 flex-[1_1_19rem]">
        <p className="m-0 text-sm leading-normal">Online payments aren’t connected. Invoices tell homeowners how to pay by check.</p>
      </Panel>
    </div>
  );
}
