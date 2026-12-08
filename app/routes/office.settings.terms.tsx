import { data, Form, useActionData, useNavigation } from "react-router";
import { Panel } from "~/components/command/Panel";
import { SettingField, SettingValue } from "~/components/settings/SettingsParts";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { Textarea } from "~/components/ui/textarea";
import { ORG_ROLES } from "~/lib/auth/roles";
import { requireRole } from "~/lib/auth/session.server";
import { getCompanySettings, termsSchema } from "~/lib/company.server";
import type { Route } from "./+types/office.settings.terms";

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireRole(request, ORG_ROLES);
  const s = await getCompanySettings(session);
  return data(
    {
      canEdit: session.user.role === "owner",
      contractBoilerplate: s.contract_boilerplate,
      warrantyTerms: s.warranty_terms,
      paymentTerms: s.payment_terms,
      depositRules: s.deposit_rules,
    },
    { headers: session.headers },
  );
}

type Result = { ok?: string; error?: string };

export async function action({ request }: Route.ActionArgs) {
  const session = await requireRole(request, ["owner"]);
  const form = await request.formData();
  const reply = (result: Result, status = 200) => data(result, { status, headers: session.headers });
  const parsed = termsSchema.safeParse({
    contractBoilerplate: form.get("contractBoilerplate"),
    warrantyTerms: form.get("warrantyTerms"),
    paymentTerms: form.get("paymentTerms"),
    depositRules: form.get("depositRules"),
  });
  if (!parsed.success) return reply({ error: parsed.error.issues[0]?.message ?? "Check the form." }, 400);
  const { data: saved, error } = await session.supabase
    .from("company_settings")
    .update({
      contract_boilerplate: parsed.data.contractBoilerplate,
      warranty_terms: parsed.data.warrantyTerms,
      payment_terms: parsed.data.paymentTerms,
      deposit_rules: parsed.data.depositRules,
      updated_by: session.user.id,
    })
    .eq("id", true)
    .select("id");
  if (error !== null) throw error;
  // Success only when the company row actually changed.
  if (saved.length !== 1) return reply({ error: "Nothing was saved. Reload the page and try again." }, 409);
  return reply({ ok: "Terms saved." });
}

const FIELDS = [
  { name: "contractBoilerplate", id: "contract-boilerplate", label: "Contract boilerplate", rows: 10, hint: "Standard contract language used by Phase 4 contracts." },
  { name: "warrantyTerms", id: "warranty-terms", label: "Warranty terms", rows: 5, hint: undefined },
  { name: "paymentTerms", id: "payment-terms", label: "Payment terms", rows: 4, hint: undefined },
  { name: "depositRules", id: "deposit-rules", label: "Deposit rules", rows: 4, hint: undefined },
] as const;

export default function TermsSettings({ loaderData }: Route.ComponentProps) {
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  return (
    <Panel title="Contract and payment terms" className="max-w-3xl">
      {loaderData.canEdit ? (
        <Form method="post" className="flex flex-col gap-4">
          {FIELDS.map((f) => (
            <SettingField key={f.name} id={f.id} label={f.label} htmlFor={f.name} isSet={loaderData[f.name] !== null} hint={f.hint}>
              <Textarea id={f.name} name={f.name} rows={f.rows} defaultValue={loaderData[f.name] ?? ""} />
            </SettingField>
          ))}
          {result?.error !== undefined && <FormMessage tone="error">{result.error}</FormMessage>}
          {result?.ok !== undefined && <FormMessage tone="info">{result.ok}</FormMessage>}
          <Button type="submit" className="self-start" disabled={navigation.state !== "idle"}>
            {navigation.state !== "idle" ? "Saving…" : "Save terms"}
          </Button>
        </Form>
      ) : (
        <dl className="m-0 flex flex-col gap-4">
          {FIELDS.map((f) => (
            <SettingValue key={f.name} id={f.id} label={f.label} value={loaderData[f.name]} />
          ))}
        </dl>
      )}
    </Panel>
  );
}
