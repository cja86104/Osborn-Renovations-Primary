import { data, Link } from "react-router";
import { DirectionsIcon, IconLink, OutlineTag, PhoneIcon } from "~/components/leads/LeadParts";
import { EmptyState } from "~/components/shell/PageHeader";
import { requireArea } from "~/lib/auth/area-guard.server";
import { formatDay } from "~/lib/clock";
import { getCompanyPublic } from "~/lib/company.server";
import { formatJobAddress } from "~/lib/job-site";
import { directionsUrl, telUrl, visitDayLabel } from "~/lib/leads";
import { getLeadSettings, siteVisits, type VisitRow } from "~/lib/leads.server";
import type { Route } from "./+types/office.site-visits";

export function meta() {
  return [{ title: "Site visits · Command Center" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  const now = new Date();
  const company = await getCompanyPublic(session.supabase);
  const timeZone = company?.timezone ?? "America/New_York";
  const [visits, settings] = await Promise.all([siteVisits(session, now, timeZone), getLeadSettings(session)]);
  return data({ ...visits, timeZone, dayLabel: formatDay(now, timeZone), messagesOn: settings.homeowner_messages_enabled }, { headers: session.headers });
}

function time(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

function TodayCard({ visit, timeZone }: { visit: VisitRow; timeZone: string }) {
  return (
    <article className="panel-cut flex flex-col gap-2.5 border border-line-strong bg-surface/90 px-3.5 py-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="hud text-2xl font-semibold">{time(visit.startsAt, timeZone)}</span>
        <OutlineTag>{visit.description}</OutlineTag>
      </div>
      <Link to={`/office/leads/${visit.leadId}`} className="text-ink">
        <span className="block text-[17px] font-semibold">{visit.name}</span>
        <span className="block text-[14px] text-ink-muted">{formatJobAddress(visit.address) ?? "No address"}</span>
        {visit.notes !== null && <span className="mt-1 block text-[13px] text-ink-muted">{visit.notes}</span>}
      </Link>
      <div className="flex gap-2">
        {visit.phone !== null && (
          <a href={telUrl(visit.phone)} className="flex min-h-11 flex-1 items-center justify-center gap-2 border border-line-strong font-semibold text-accent">
            <PhoneIcon />
            Call
          </a>
        )}
        <a
          href={directionsUrl(visit.address)}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-11 flex-1 items-center justify-center gap-2 border border-line-strong font-semibold text-accent"
        >
          <DirectionsIcon />
          Directions
        </a>
      </div>
    </article>
  );
}

/** Site visits: today, then upcoming (locked mockup SiteVisits, spec §7.6). The calendar arrives in Phase 7. */
export default function SiteVisits({ loaderData }: Route.ComponentProps) {
  const { today, upcoming, timeZone, messagesOn } = loaderData;
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <div className="flex items-center gap-3 border-b border-line pb-3">
        <Link to="/office/leads" className="hud text-[11px] text-accent">
          ← Leads
        </Link>
        <h1 className="m-0 font-heading text-3xl font-semibold">Site visits</h1>
      </div>
      <h2 className="hud m-0 text-[11px] text-accent">Today · {loaderData.dayLabel}</h2>
      {today.length === 0 ? (
        <p className="m-0 text-[15px] text-ink-muted">No visits today.</p>
      ) : (
        today.map((visit) => <TodayCard key={visit.id} visit={visit} timeZone={timeZone} />)
      )}
      <h2 className="hud m-0 mt-1.5 text-[11px] text-ink-muted">Upcoming</h2>
      {upcoming.length === 0 ? (
        <EmptyState title="Nothing booked">Book a visit from a lead.</EmptyState>
      ) : (
        <ul className="m-0 list-none divide-y divide-line border border-line p-0">
          {upcoming.map((visit) => (
            <li key={visit.id} className="flex items-center gap-3 px-3.5 py-2.5">
              <Link to={`/office/leads/${visit.leadId}`} className="flex min-w-0 flex-1 gap-3 text-ink">
                <span className="hud w-20 shrink-0 text-[14px] font-semibold text-accent">
                  {visitDayLabel(visit.startsAt, timeZone)}
                  <br />
                  {time(visit.startsAt, timeZone)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{visit.name}</span>
                  <span className="block truncate text-[13px] text-ink-muted">
                    {visit.description}
                    {visit.address.city === null ? "" : ` · ${visit.address.city}`}
                  </span>
                </span>
              </Link>
              <IconLink href={directionsUrl(visit.address)} label={`Directions to ${visit.address.address_line1 ?? visit.name}`} external>
                <DirectionsIcon />
              </IconLink>
            </li>
          ))}
        </ul>
      )}
      {!messagesOn && (
        <p className="m-0 text-[12px] text-ink-muted">Homeowner confirmations and day-before reminders turn on once email is approved.</p>
      )}
    </div>
  );
}
