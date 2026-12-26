import { useId } from "react";
import { data, Form, useActionData, useNavigation } from "react-router";
import { z } from "zod";
import { Panel } from "~/components/command/Panel";
import { ContractTemplateEditor } from "~/components/settings/ContractTemplateEditor";
import { SettingField, SettingValue } from "~/components/settings/SettingsParts";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { Textarea } from "~/components/ui/textarea";
import { ORG_ROLES } from "~/lib/auth/roles";
import { requireRole } from "~/lib/auth/session.server";
import { formatDate } from "~/lib/clock";
import { getCompanyPublic, getCompanySettings, termsSchema } from "~/lib/company.server";
import { ContractTemplateError, contractTemplateSchema, loadContractTemplate, saveContractTemplate } from "~/lib/contract-template.server";
import type { Route } from "./+types/office.settings.terms";

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireRole(request, ORG_ROLES);
  const [s, template, company] = await Promise.all([getCompanySettings(session), loadContractTemplate(session), getCompanyPublic(session.supabase)]);
  let savedLine: string | null = null;
  if (template.number !== null && template.savedAt !== null) {
    const date = formatDate(new Date(template.savedAt), company?.timezone ?? "UTC");
    let by: string | null = null;
    if (template.savedBy !== null) {
      const person = await session.supabase.from("profiles").select("display_name").eq("id", template.savedBy).maybeSingle();
      if (person.error !== null) throw person.error;
      by = person.data?.display_name ?? null;
    }
    savedLine = `Version ${String(template.number)} · saved ${date}${by === null ? "" : ` by ${by}`}`;
  }
  return data(
    {
      canEdit: session.user.role === "owner",
      template: { number: template.number, sections: template.sections, savedLine },
      warrantyTerms: s.warranty_terms,
      paymentTerms: s.payment_terms,
      depositRules: s.deposit_rules,
    },
    { headers: session.headers },
  );
}

type Result = { form: "template" | "terms"; ok?: string; error?: string };
const intentSchema = z.object({ intent: z.enum(["template", "terms"]) });

export async function action({ request }: Route.ActionArgs) {
  const session = await requireRole(request, ["owner"]);
  const form = await request.formData();
  const reply = (result: Result, status = 200) => data(result, { status, headers: session.headers });
  const intent = intentSchema.safeParse({ intent: form.get("intent") });
  if (!intent.success) return reply({ form: "terms", error: "Reload the page and try again." }, 400);

  if (intent.data.intent === "template") {
    const parsed = contractTemplateSchema.safeParse({ sections: form.get("sections") });
    if (!parsed.success) return reply({ form: "template", error: parsed.error.issues[0]?.message ?? "Check the template." }, 400);
    try {
      const number = await saveContractTemplate(session, parsed.data);
      return reply({ form: "template", ok: `Contract template saved as version ${String(number)}.` });
    } catch (error) {
      if (error instanceof ContractTemplateError) return reply({ form: "template", error: error.message }, 409);
      throw error;
    }
  }

  const parsed = termsSchema.safeParse({
    warrantyTerms: form.get("warrantyTerms"),
    paymentTerms: form.get("paymentTerms"),
    depositRules: form.get("depositRules"),
  });
  if (!parsed.success) return reply({ form: "terms", error: parsed.error.issues[0]?.message ?? "Check the form." }, 400);
  const { data: saved, error } = await session.supabase
    .from("company_settings")
    .update({
      warranty_terms: parsed.data.warrantyTerms,
      payment_terms: parsed.data.paymentTerms,
      deposit_rules: parsed.data.depositRules,
      updated_by: session.user.id,
    })
    .eq("id", true)
    .select("id");
  if (error !== null) throw error;
  // Success only when the company row actually changed.
  if (saved.length !== 1) return reply({ form: "terms", error: "Nothing was saved. Reload the page and try again." }, 409);
  return reply({ form: "terms", ok: "Terms saved." });
}

const FIELDS = [
  { name: "warrantyTerms", id: "warranty-terms", label: "Warranty terms", rows: 5, hint: "Printed as the contract's last section. Homeowners initial it." },
  { name: "paymentTerms", id: "payment-terms", label: "Payment terms", rows: 4, hint: "Printed under the payment schedule." },
  { name: "depositRules", id: "deposit-rules", label: "Deposit rules", rows: 4, hint: "Shown to office beside the schedule on Prepare contract." },
] as const;

export default function TermsSettings({ loaderData }: Route.ComponentProps) {
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const { template } = loaderData;
  const templateHeading = useId();
  const said = (form: Result["form"], key: "ok" | "error") => (result?.form === form ? (result[key] ?? null) : null);

  return (
    <div className="flex max-w-4xl flex-col gap-5">
      <Panel title="Contract template" headingId={templateHeading}>
        <div className="mb-4 flex flex-col gap-1">
          <p className="tabular m-0 text-[13px] text-ink-muted">{template.savedLine ?? "Not saved yet"}</p>
          <p className="m-0 text-[13px] text-ink-muted">
            Your contract&apos;s own wording, in sections. The app adds the parties, the work and price, the payment schedule and
            dates above these sections. Contracts already sent keep the version they were sent with. Only owners can edit; office
            can read.
          </p>
        </div>
        {loaderData.canEdit ? (
          <ContractTemplateEditor
            key={template.number ?? "new"}
            sections={template.sections}
            nextNumber={(template.number ?? 0) + 1}
            busy={busy}
            error={said("template", "error")}
            ok={said("template", "ok")}
          />
        ) : template.sections.length === 0 ? (
          <dl className="m-0">
            <SettingValue id="contract-template" label="Sections" value={null} />
          </dl>
        ) : (
          <ol className="m-0 flex list-none flex-col gap-4 p-0">
            {template.sections.map((s, i) => (
              <li key={s.key} className="flex flex-col gap-1">
                <h3 className="m-0 flex items-baseline gap-2 font-heading text-lg font-normal">
                  {`${String(i + 1)} · ${s.title}`}
                  {s.initial && <span className="hud text-[10px] text-accent">Initial here</span>}
                </h3>
                <p className="m-0 text-[15px] whitespace-pre-line text-ink">{s.text}</p>
              </li>
            ))}
          </ol>
        )}
      </Panel>

      <Panel title="Warranty and payment terms">
        {loaderData.canEdit ? (
          <Form method="post" className="flex flex-col gap-4">
            <input type="hidden" name="intent" value="terms" />
            {FIELDS.map((f) => (
              <SettingField key={f.name} id={f.id} label={f.label} htmlFor={f.name} isSet={loaderData[f.name] !== null} hint={f.hint}>
                <Textarea id={f.name} name={f.name} rows={f.rows} defaultValue={loaderData[f.name] ?? ""} />
              </SettingField>
            ))}
            {said("terms", "error") !== null && <FormMessage tone="error">{said("terms", "error")}</FormMessage>}
            {said("terms", "ok") !== null && <FormMessage tone="info">{said("terms", "ok")}</FormMessage>}
            <Button type="submit" className="self-start" disabled={busy}>
              {busy ? "Saving…" : "Save terms"}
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
    </div>
  );
}
