import { data } from "react-router";
import { Panel } from "~/components/command/Panel";
import { requireArea } from "~/lib/auth/area-guard.server";
import type { RequiredSession } from "~/lib/auth/session.server";
import { getBrand } from "~/lib/brand.server";
import { formatDay } from "~/lib/clock";
import { jobStatusLabel } from "~/lib/jobs";
import type { Route } from "./+types/field._index";

export function meta() {
  return [{ title: "Today" }];
}

type CrewLead = { name: string; phone: string | null };

/**
 * A phone job_contacts shared, or null. The generated type says string, but the function returns null wherever
 * the phone is withheld, so the value is taken as possibly null here.
 */
function sharedPhone(value: string | null): string | null {
  const phone = value?.trim() ?? "";
  return phone === "" ? null : phone;
}

/** The job's crew lead as this person may see them (0002 job_contacts: a crew lead's phone only reaches their crew). */
async function crewLeadOf(session: RequiredSession, jobId: string): Promise<CrewLead | null> {
  const { data: contacts, error } = await session.supabase.rpc("job_contacts", { p_job: jobId });
  if (error !== null) throw error;
  const lead = contacts.find((c) => c.job_role === "crew_lead" && c.user_id !== session.user.id);
  if (lead === undefined) return null;
  return { name: lead.display_name, phone: sharedPhone(lead.phone) };
}

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireArea(request, "field");
  // RLS limits jobs to the ones this person is on.
  const [jobs, brand] = await Promise.all([
    session.supabase.from("jobs").select("id, name, status").order("created_at", { ascending: false }),
    getBrand(session.supabase),
  ]);
  if (jobs.error !== null) throw jobs.error;
  if (brand === null) throw data("The company isn't set up yet.", { status: 503, headers: session.headers });
  const cards = await Promise.all(
    jobs.data.map(async (job) => ({ id: job.id, name: job.name, status: job.status, lead: await crewLeadOf(session, job.id) })),
  );
  return data({ day: formatDay(new Date(), brand.timeZone), cards }, { headers: session.headers });
}

/**
 * The crew "Today" screen (locked crew mockup). Phase 1 shows the date and the jobs this person is on; the clock,
 * tasks, photos, voice notes, crew on site and daily log arrive with Phase 8.
 */
export default function FieldToday({ loaderData }: Route.ComponentProps) {
  const { day, cards } = loaderData;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="m-0 font-heading text-5xl leading-none font-bold text-ink">Today</h1>
        <p className="m-0 text-lg text-ink">{day}</p>
      </div>
      {cards.length === 0 ? (
        <p className="m-0 text-lg text-ink-muted">No jobs yet. The office will add you to a job here.</p>
      ) : (
        cards.map((card) => (
          <Panel key={card.id} title={card.name}>
            <div className="flex flex-col gap-2 text-[17px]">
              <p className="m-0">{jobStatusLabel(card.status)}</p>
              {card.lead !== null &&
                (card.lead.phone === null ? (
                  <p className="m-0 text-ink-muted">Crew lead: {card.lead.name}</p>
                ) : (
                  <a
                    href={`tel:${card.lead.phone.replace(/[^\d+]/g, "")}`}
                    className="inline-flex min-h-12 items-center font-semibold text-ink underline underline-offset-4"
                  >
                    Crew lead: {card.lead.name} · {card.lead.phone}
                  </a>
                ))}
            </div>
          </Panel>
        ))
      )}
    </div>
  );
}
