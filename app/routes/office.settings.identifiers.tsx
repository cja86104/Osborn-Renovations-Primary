import { data, Form, useActionData, useNavigation } from "react-router";
import { z } from "zod";
import { Panel } from "~/components/command/Panel";
import { SettingField } from "~/components/settings/SettingsParts";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { ORG_ROLES } from "~/lib/auth/roles";
import { requireRole } from "~/lib/auth/session.server";
import { identifierSchema } from "~/lib/company.server";
import type { Route } from "./+types/office.settings.identifiers";

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireRole(request, ORG_ROLES);
  const { data: rows, error } = await session.supabase
    .from("company_identifiers")
    .select("id, label, value, show_on_documents, show_on_website")
    .order("sort_order")
    .order("created_at");
  if (error !== null) throw error;
  return data({ canEdit: session.user.role === "owner", identifiers: rows }, { headers: session.headers });
}

type Result = { ok?: string; error?: string };

export async function action({ request }: Route.ActionArgs) {
  const session = await requireRole(request, ["owner"]);
  const form = await request.formData();
  const reply = (result: Result, status = 200) => data(result, { status, headers: session.headers });

  if (form.get("intent") === "add") {
    const parsed = identifierSchema.safeParse({
      label: form.get("label"),
      value: form.get("value"),
      showOnDocuments: form.get("showOnDocuments"),
      showOnWebsite: form.get("showOnWebsite"),
    });
    if (!parsed.success) return reply({ error: parsed.error.issues[0]?.message ?? "Check the form." }, 400);
    const { error } = await session.supabase.from("company_identifiers").insert({
      label: parsed.data.label,
      value: parsed.data.value,
      show_on_documents: parsed.data.showOnDocuments,
      show_on_website: parsed.data.showOnWebsite,
    });
    if (error !== null) throw error;
    return reply({ ok: "Identifier added." });
  }

  if (form.get("intent") === "remove") {
    const id = z.uuid().safeParse(form.get("id"));
    if (!id.success) return reply({ error: "That identifier no longer exists." }, 400);
    const { data: removed, error } = await session.supabase.from("company_identifiers").delete().eq("id", id.data).select("id");
    if (error !== null) throw error;
    if (removed.length === 0) return reply({ error: "That identifier was already removed." }, 409);
    return reply({ ok: "Identifier removed." });
  }

  return reply({ error: "Something went wrong. Please try again." }, 400);
}

function where(row: { show_on_documents: boolean; show_on_website: boolean }): string {
  const places = [row.show_on_documents ? "documents" : null, row.show_on_website ? "website" : null].filter((p) => p !== null);
  return places.length === 0 ? "Internal only" : `Shown on ${places.join(" and ")}`;
}

export default function IdentifiersSettings({ loaderData }: Route.ComponentProps) {
  const { canEdit, identifiers } = loaderData;
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
      <Panel title="Licenses and identifiers" bodyClassName="p-0">
        {identifiers.length === 0 ? (
          <p className="m-0 p-4 text-[15px] text-ink-muted">Not set yet</p>
        ) : (
          <ul className="m-0 list-none divide-y divide-line p-0">
            {identifiers.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="flex min-w-0 flex-col">
                  <span className="font-medium">{row.label}</span>
                  <span className="hud tabular text-[13px] text-accent">{row.value}</span>
                  <span className="text-sm text-ink-muted">{where(row)}</span>
                </div>
                {canEdit && (
                  <Form method="post">
                    <input type="hidden" name="intent" value="remove" />
                    <input type="hidden" name="id" value={row.id} />
                    <Button type="submit" variant="ghost" size="sm" disabled={busy}>
                      Remove
                    </Button>
                  </Form>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {canEdit && (
        <Panel title="Add an identifier">
          <Form method="post" className="flex flex-col gap-4">
            <input type="hidden" name="intent" value="add" />
            <SettingField id="identifier-label" label="Label" htmlFor="label" isSet hint="For example: PA HIC number, EIN, EPA lead-safe certification.">
              <Input id="label" name="label" required maxLength={80} />
            </SettingField>
            <SettingField id="identifier-value" label="Number or value" htmlFor="value" isSet>
              <Input id="value" name="value" required maxLength={120} />
            </SettingField>
            <div className="flex items-center gap-3">
              <Checkbox id="showOnDocuments" name="showOnDocuments" />
              <Label htmlFor="showOnDocuments">Show on documents</Label>
            </div>
            <div className="flex items-center gap-3">
              <Checkbox id="showOnWebsite" name="showOnWebsite" />
              <Label htmlFor="showOnWebsite">Show on website</Label>
            </div>
            {result?.error !== undefined && <FormMessage tone="error">{result.error}</FormMessage>}
            {result?.ok !== undefined && <FormMessage tone="info">{result.ok}</FormMessage>}
            <Button type="submit" className="self-start" disabled={busy}>
              Add identifier
            </Button>
          </Form>
        </Panel>
      )}
    </div>
  );
}
