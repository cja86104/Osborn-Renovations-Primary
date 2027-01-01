import { useEffect, useRef } from "react";
import { data, Form, redirect, useSubmit } from "react-router";
import { Conversation, Notice } from "~/components/messages/Conversation";
import { ConversationCard, type ConversationCardData } from "~/components/messages/ConversationCard";
import { requireArea } from "~/lib/auth/area-guard.server";
import { areaFor } from "~/lib/auth/areas";
import { getBrand } from "~/lib/brand.server";
import { normalizePhone, telUrl } from "~/lib/leads";
import { agoLabel, conversationPath, peopleLine, previewOf, titleOf, type MessageRow, type Viewer } from "~/lib/messages";
import { myConversations, readConversationFor } from "~/lib/messages.server";
import { pickJob } from "~/lib/portal";
import { jobParam } from "~/lib/search-params";
import { requireUser } from "~/lib/auth/session.server";
import type { Route } from "./+types/messages._index";

export function meta() {
  return [{ title: "Messages" }];
}

function cardOf(area: string, row: MessageRow, viewer: Viewer, now: Date, timeZone: string): ConversationCardData {
  return {
    to: conversationPath(area, row),
    title: titleOf(row, viewer),
    line: peopleLine(row, viewer),
    when: row.last === null ? null : agoLabel(row.last.at, now, timeZone),
    preview: previewOf(row),
    unread: row.unread > 0,
  };
}

/**
 * Messages for crew, trade partners and homeowners (Phase 6A spec §7). Crew and trade partners get their conversations;
 * a homeowner gets the one about the project they have open, with any other listed under it.
 */
export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const session = await requireUser(request);
  const area = areaFor(session.user.role);
  // The office's inbox is its own screen; someone in another area's address is sent to their own.
  if (area === "office" || !url.pathname.startsWith(`/${area}/`)) throw redirect(area === "office" ? "/office" : `/${area}/messages`, { headers: session.headers });
  await requireArea(request, area);
  const viewer: Viewer = { id: session.user.id, role: session.user.role };
  const [rows, brand, jobs] = await Promise.all([
    myConversations(session),
    getBrand(session.supabase),
    area === "portal" ? session.supabase.from("jobs").select("id, name, created_at").order("created_at", { ascending: false }) : null,
  ]);
  if (jobs !== null && jobs.error !== null) throw jobs.error;
  if (brand === null) throw data("The company isn't set up yet.", { status: 503, headers: session.headers });
  const now = new Date();
  const common = { area, viewer, timeZone: brand.timeZone, phone: brand.phone, readAt: now.toISOString() };
  const card = (row: MessageRow) => cardOf(area, row, viewer, now, brand.timeZone);
  const channels = rows.filter((r) => r.kind === "private").map(card);

  if (area === "portal") {
    const projects = jobs?.data ?? [];
    const job = pickJob(projects, jobParam(url));
    const target = job === null ? null : ({ kind: "homeowner", job: job.id } as const);
    const answer = target === null ? null : await readConversationFor(session, target);
    return data(
      {
        ...common,
        view: "project" as const,
        job: job === null ? null : { id: job.id, name: job.name },
        projects: projects.map((p) => ({ id: p.id, name: p.name })),
        target,
        page: answer?.kind === "page" ? answer.page : null,
        channels,
      },
      { headers: session.headers },
    );
  }
  return data(
    { ...common, view: "list" as const, office: rows.filter((r) => r.kind === "direct").map(card), jobs: rows.filter((r) => r.kind !== "direct" && r.kind !== "private").map(card), channels },
    { headers: session.headers },
  );
}

const SECTION = "m-0 mt-1.5 font-heading text-[26px] leading-[1.15] font-semibold text-ink";

export default function Messages({ loaderData }: Route.ComponentProps) {
  return loaderData.view === "project" ? <ProjectMessages {...loaderData} /> : <MessagesList {...loaderData} />;
}

type ListData = Extract<Route.ComponentProps["loaderData"], { view: "list" }>;

function MessagesList({ area, office, jobs, channels, phone }: ListData) {
  const tone = area === "field" ? ("daylight" as const) : ("dark" as const);
  const nothing = office.length + jobs.length + channels.length === 0;
  return (
    <div className="flex w-full max-w-3xl flex-col gap-4.5">
      <h1 className={tone === "daylight" ? "m-0 font-heading text-[46px] leading-none font-bold text-ink" : "m-0 font-heading text-4xl leading-tight font-medium text-ink italic"}>Messages</h1>
      {nothing && <p className="m-0 text-lg text-ink-muted">No jobs yet. Once the office adds you to one, you can write to them here.</p>}
      {office.map((c) => (
        <ConversationCard key={c.to} card={c} tone={tone} />
      ))}
      {jobs.length > 0 && <h2 className={SECTION}>Your jobs</h2>}
      {jobs.map((c) => (
        <ConversationCard key={c.to} card={c} tone={tone} />
      ))}
      {channels.length > 0 && <h2 className={SECTION}>Private channels</h2>}
      {channels.map((c) => (
        <ConversationCard key={c.to} card={c} tone={tone} />
      ))}
      {phone !== null && (
        <p className="m-0 text-base text-ink-muted">
          Something urgent?{" "}
          <a href={telUrl(normalizePhone(phone) ?? phone.replace(/\D/g, ""))} className="inline-flex min-h-11 items-center font-semibold text-ink underline decoration-accent underline-offset-4">
            Call the office
          </a>
        </p>
      )}
    </div>
  );
}

type ProjectData = Extract<Route.ComponentProps["loaderData"], { view: "project" }>;

function ProjectMessages({ job, projects, page, target, channels, viewer, timeZone, readAt, phone }: ProjectData) {
  const line = page === null || job === null ? null : `${job.name} · ${peopleLine(page, viewer).replace(/^You/, "you")}`;
  const header = (
    <div className="border-b border-line-strong px-4 pt-5.5 pb-4">
      <div className="mx-auto flex max-w-3xl flex-col gap-1.5">
        <h1 className="m-0 font-heading text-4xl leading-[1.1] font-medium text-ink italic">Messages</h1>
        {line !== null && <p className="m-0 text-[15px] text-ink-muted [overflow-wrap:anywhere]">{line}</p>}
        {job !== null && projects.length > 1 && <ProjectPicker key={job.id} projects={projects} current={job.id} />}
        {channels.length > 0 && (
          <div className="mt-2 flex flex-col gap-3">
            {channels.map((c) => (
              <ConversationCard key={c.to} card={c} tone="dark" />
            ))}
          </div>
        )}
      </div>
    </div>
  );
  if (page === null || job === null) {
    return (
      <div data-fills="" className="flex flex-1 flex-col">
        {header}
        <Notice>
          <p className="m-0">Once the office adds your project, you can write to them here.</p>
        </Notice>
      </div>
    );
  }
  return <Conversation key={job.id} page={page} target={target} viewer={viewer} tone="dark" timeZone={timeZone} readAt={readAt} phone={phone} header={header} back={null} draftKey={`message:${viewer.id}:homeowner:${job.id}`} />;
}

/** As on the portal home: a project chosen before the page runs is opened once it does. */
function ProjectPicker({ projects, current }: { projects: { id: string; name: string }[]; current: string }) {
  const submit = useSubmit();
  const picker = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    if (picker.current !== null && picker.current.value !== current) void submit(picker.current.form);
  }, [current, submit]);
  return (
    <Form method="get" className="mt-2">
      <label htmlFor="job" className="sr-only">
        Your projects
      </label>
      <select
        ref={picker}
        id="job"
        name="job"
        autoComplete="off"
        defaultValue={current}
        onChange={(event) => {
          void submit(event.currentTarget.form);
        }}
        className="min-h-12 w-full rounded-sm border border-line-strong bg-(--cc-deep) px-3 text-[17px] text-ink sm:w-auto"
      >
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </Form>
  );
}
