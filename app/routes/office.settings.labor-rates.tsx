import { data, Form, useActionData, useNavigation } from "react-router";
import { z } from "zod";
import { Panel } from "~/components/command/Panel";
import { SettingField } from "~/components/settings/SettingsParts";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { fieldClass, Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { ORG_ROLES, roleLabel } from "~/lib/auth/roles";
import { requireRole } from "~/lib/auth/session.server";
import { todayIn } from "~/lib/clock";
import { getCompanySettings, laborRateSchema } from "~/lib/company.server";
import { currentRateIds } from "~/lib/labor-rates";
import { formatCents } from "~/lib/money";
import { cn } from "~/lib/utils";
import type { Route } from "./+types/office.settings.labor-rates";

const RATE_ROLES = ["owner", "office", "crew_lead", "crew"] as const;

async function companyToday(session: Awaited<ReturnType<typeof requireRole>>): Promise<string> {
  const settings = await getCompanySettings(session);
  return todayIn(new Date(), settings.timezone);
}

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireRole(request, ORG_ROLES);
  const [rates, today] = await Promise.all([
    session.supabase
      .from("labor_rates")
      .select("id, role, rate_cents_per_hour, effective_from")
      .order("role")
      .order("effective_from", { ascending: false }),
    companyToday(session),
  ]);
  if (rates.error !== null) throw rates.error;
  const current = currentRateIds(rates.data, today);
  return data(
    {
      canEdit: session.user.role === "owner",
      today,
      rates: rates.data.map((r) => ({
        id: r.id,
        role: roleLabel(r.role),
        rate: formatCents(r.rate_cents_per_hour),
        from: r.effective_from,
        status: current.has(r.id) ? "Current" : r.effective_from > today ? "Upcoming" : "Earlier",
        removable: r.effective_from > today,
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
  const today = await companyToday(session);

  if (form.get("intent") === "add") {
    const parsed = laborRateSchema(today).safeParse({
      role: form.get("role"),
      rate: form.get("rate"),
      effectiveFrom: form.get("effectiveFrom"),
      confirmBackdate: form.get("confirmBackdate"),
    });
    if (!parsed.success) return reply({ error: parsed.error.issues[0]?.message ?? "Check the form." }, 400);
    const { error } = await session.supabase.from("labor_rates").insert({
      role: parsed.data.role,
      rate_cents_per_hour: parsed.data.rateCents,
      effective_from: parsed.data.effectiveFrom,
    });
    if (error !== null) {
      if (error.code === "23505") return reply({ error: "That role already has a rate starting on that date." }, 400);
      throw error;
    }
    return reply({ ok: "Rate added." });
  }

  if (form.get("intent") === "remove") {
    const id = z.uuid().safeParse(form.get("id"));
    if (!id.success) return reply({ error: "That rate no longer exists." }, 400);
    // Only rates that have not started can be removed; started rates are history.
    // Postgres refuses to delete a rate that has started (0011); report success only when a row went.
    const { data: removed, error } = await session.supabase
      .from("labor_rates")
      .delete()
      .eq("id", id.data)
      .gt("effective_from", today)
      .select("id");
    if (error !== null) throw error;
    if (removed.length === 0) return reply({ error: "That rate has started or was already removed, so it stays." }, 409);
    return reply({ ok: "Rate removed." });
  }

  return reply({ error: "Something went wrong. Please try again." }, 400);
}

export default function LaborRatesSettings({ loaderData }: Route.ComponentProps) {
  const { canEdit, today, rates } = loaderData;
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
      <Panel title="Hourly labor rates" bodyClassName="p-0">
        {rates.length === 0 ? (
          <p className="m-0 p-4 text-[15px] text-ink-muted">Not set yet</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[15px]">
              <thead>
                <tr className="hud text-[11px] text-ink-muted">
                  <th className="px-4 py-2 font-semibold">Role</th>
                  <th className="px-4 py-2 font-semibold">Rate per hour</th>
                  <th className="px-4 py-2 font-semibold">Starts</th>
                  <th className="px-4 py-2 font-semibold">Status</th>
                  {canEdit && <th className="px-4 py-2" aria-label="Actions" />}
                </tr>
              </thead>
              <tbody>
                {rates.map((r) => (
                  <tr key={r.id} className="border-t border-line">
                    <td className="px-4 py-3">{r.role}</td>
                    <td className="tabular px-4 py-3 font-medium">{r.rate}</td>
                    <td className="tabular px-4 py-3">{r.from}</td>
                    <td className={cn("hud px-4 py-3 text-[11px]", r.status === "Current" ? "text-accent" : "text-ink-muted")}>{r.status}</td>
                    {canEdit && (
                      <td className="px-4 py-2 text-right">
                        {r.removable && (
                          <Form method="post">
                            <input type="hidden" name="intent" value="remove" />
                            <input type="hidden" name="id" value={r.id} />
                            <Button type="submit" variant="ghost" size="sm" disabled={busy}>
                              Remove
                            </Button>
                          </Form>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      {canEdit && (
        <Panel title="Add a rate">
          <Form method="post" className="flex flex-col gap-4">
            <input type="hidden" name="intent" value="add" />
            <SettingField id="rate-role" label="Role" htmlFor="role" isSet>
              <select id="role" name="role" required className={cn(fieldClass, "h-11")} defaultValue="crew">
                {RATE_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {roleLabel(role)}
                  </option>
                ))}
              </select>
            </SettingField>
            <SettingField id="rate-amount" label="Hourly rate ($)" htmlFor="rate" isSet>
              <Input id="rate" name="rate" inputMode="decimal" required className="tabular max-w-40" />
            </SettingField>
            <SettingField id="rate-start" label="Starts on" htmlFor="effectiveFrom" isSet hint="New rates start today or later.">
              <Input id="effectiveFrom" name="effectiveFrom" type="date" required defaultValue={today} className="max-w-52" />
            </SettingField>
            <div className="flex items-center gap-3">
              <Checkbox id="confirmBackdate" name="confirmBackdate" />
              <Label htmlFor="confirmBackdate">Confirm backdating</Label>
            </div>
            {result?.error !== undefined && <FormMessage tone="error">{result.error}</FormMessage>}
            {result?.ok !== undefined && <FormMessage tone="info">{result.ok}</FormMessage>}
            <Button type="submit" className="self-start" disabled={busy}>
              Add rate
            </Button>
          </Form>
        </Panel>
      )}
    </div>
  );
}
