import { data, Form, useActionData, useNavigation } from "react-router";
import { Panel } from "~/components/command/Panel";
import { SettingField, SettingValue } from "~/components/settings/SettingsParts";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { ORG_ROLES } from "~/lib/auth/roles";
import { requireRole } from "~/lib/auth/session.server";
import { financialSchema } from "~/lib/company.server";
import type { Route } from "./+types/office.settings.financial";

/** Basis points as percent text: 1850 → "18.5". */
function percent(bps: number | null): string | null {
  return bps === null ? null : String(bps / 100);
}

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireRole(request, ORG_ROLES);
  const { data: row, error } = await session.supabase
    .from("company_financial_settings")
    .select("default_markup_bps, overhead_bps, sales_tax_bps")
    .single();
  if (error !== null) throw error;
  return data(
    {
      canEdit: session.user.role === "owner",
      markup: percent(row.default_markup_bps),
      overhead: percent(row.overhead_bps),
      salesTax: percent(row.sales_tax_bps),
    },
    { headers: session.headers },
  );
}

type Result = { ok?: string; error?: string };

export async function action({ request }: Route.ActionArgs) {
  const session = await requireRole(request, ["owner"]);
  const form = await request.formData();
  const reply = (result: Result, status = 200) => data(result, { status, headers: session.headers });
  const parsed = financialSchema.safeParse({
    markup: form.get("markup"),
    overhead: form.get("overhead"),
    salesTax: form.get("salesTax"),
  });
  if (!parsed.success) return reply({ error: parsed.error.issues[0]?.message ?? "Check the form." }, 400);
  const { data: saved, error } = await session.supabase
    .from("company_financial_settings")
    .update({
      default_markup_bps: parsed.data.markupBps,
      overhead_bps: parsed.data.overheadBps,
      sales_tax_bps: parsed.data.salesTaxBps,
      updated_by: session.user.id,
    })
    .eq("id", true)
    .select("id");
  if (error !== null) throw error;
  // Success only when the financial settings row actually changed.
  if (saved.length !== 1) return reply({ error: "Nothing was saved. Reload the page and try again." }, 409);
  return reply({ ok: "Financial settings saved." });
}

const FIELDS = [
  { name: "markup", id: "markup", label: "Default markup (%)", hint: "Applied to new estimates." },
  { name: "overhead", id: "overhead", label: "Overhead (%)", hint: "Used in job costing." },
  { name: "salesTax", id: "sales-tax", label: "Sales tax (%)", hint: "Charged on taxable materials." },
] as const;

export default function FinancialSettings({ loaderData }: Route.ComponentProps) {
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  return (
    <Panel title="Financial" className="max-w-2xl">
      {loaderData.canEdit ? (
        <Form method="post" className="flex flex-col gap-4">
          {FIELDS.map((f) => (
            <SettingField key={f.name} id={f.id} label={f.label} htmlFor={f.name} isSet={loaderData[f.name] !== null} hint={f.hint}>
              <Input id={f.name} name={f.name} inputMode="decimal" defaultValue={loaderData[f.name] ?? ""} className="tabular max-w-40" />
            </SettingField>
          ))}
          {result?.error !== undefined && <FormMessage tone="error">{result.error}</FormMessage>}
          {result?.ok !== undefined && <FormMessage tone="info">{result.ok}</FormMessage>}
          <Button type="submit" className="self-start" disabled={navigation.state !== "idle"}>
            {navigation.state !== "idle" ? "Saving…" : "Save financial settings"}
          </Button>
        </Form>
      ) : (
        <dl className="m-0 flex flex-col gap-4">
          {FIELDS.map((f) => {
            const value = loaderData[f.name];
            return <SettingValue key={f.name} id={f.id} label={f.label} value={value === null ? null : `${value}%`} />;
          })}
        </dl>
      )}
    </Panel>
  );
}
