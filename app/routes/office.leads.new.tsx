import { data, Link, redirect, useActionData, useNavigation } from "react-router";
import { NewLeadForm } from "~/components/leads/NewLeadForm";
import { requireArea } from "~/lib/auth/area-guard.server";
import { getCompanyPublic } from "~/lib/company.server";
import { geocodeAddress } from "~/lib/geocode.server";
import { instantToLocalInput } from "~/lib/leads";
import { createLead, LeadActionError, newLeadSchema, ownerChoices } from "~/lib/leads.server";
import type { Route } from "./+types/office.leads.new";

export function meta() {
  return [{ title: "New lead · Command Center" }];
}

/** Tomorrow at 9:00 AM in the company's timezone, as the form's starting "next step" time. */
function tomorrowMorning(now: Date, timeZone: string): string {
  const tomorrow = instantToLocalInput(new Date(now.getTime() + 86_400_000).toISOString(), timeZone);
  return `${tomorrow.slice(0, 10)}T09:00`;
}

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  const [owners, company] = await Promise.all([ownerChoices(session), getCompanyPublic(session.supabase)]);
  const timeZone = company?.timezone ?? "America/New_York";
  return data({ owners, me: session.user.id, defaultDue: tomorrowMorning(new Date(), timeZone) }, { headers: session.headers });
}

export async function action({ request }: Route.ActionArgs) {
  const session = await requireArea(request, "office");
  const reply = (error: string, status: number) => data({ error }, { status, headers: session.headers });
  const parsed = newLeadSchema.safeParse(Object.fromEntries(await request.formData()));
  if (!parsed.success) return reply(parsed.error.issues[0]?.message ?? "Check the lead's details.", 400);
  const company = await getCompanyPublic(session.supabase);
  try {
    const { id, notice } = await createLead(session, parsed.data, company?.timezone ?? "America/New_York", (site) => geocodeAddress(site));
    throw redirect(notice === null ? `/office/leads/${id}` : `/office/leads/${id}?pin=${notice}`, { headers: session.headers });
  } catch (error) {
    if (error instanceof LeadActionError) return reply(error.message, 409);
    throw error;
  }
}

export default function NewLead({ loaderData }: Route.ComponentProps) {
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
      <div className="flex items-center gap-3 border-b border-line pb-3">
        <Link to="/office/leads" className="hud text-[11px] text-accent">
          ← Leads
        </Link>
        <h1 className="m-0 font-heading text-3xl font-semibold">New lead</h1>
      </div>
      <NewLeadForm
        owners={loaderData.owners}
        me={loaderData.me}
        defaultDue={loaderData.defaultDue}
        error={result?.error ?? null}
        busy={navigation.state === "submitting"}
      />
    </div>
  );
}
