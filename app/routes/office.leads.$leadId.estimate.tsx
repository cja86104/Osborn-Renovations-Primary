import { type ReactNode, type SyntheticEvent, useCallback, useState } from "react";
import {
  data,
  Form,
  Link,
  redirect,
  type ShouldRevalidateFunctionArgs,
  useActionData,
  useBlocker,
  useLoaderData,
  useNavigation,
} from "react-router";
import { z } from "zod";
import { AddFromLibrarySheet, itemPriceText, type LibraryChoice } from "~/components/estimate/AddFromLibrarySheet";
import { FIXED_SCOPE, SectionCard } from "~/components/estimate/SectionCard";
import { TemplateForm } from "~/components/estimate/TemplateForm";
import { TotalsBar } from "~/components/estimate/TotalsBar";
import { VersionsPanel, VersionsSheet } from "~/components/estimate/VersionsSheet";
import { KIND_LABELS } from "~/components/library/ItemForm";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import { TapButton } from "~/components/ui/tap-button";
import { Textarea } from "~/components/ui/textarea";
import { requireArea } from "~/lib/auth/area-guard.server";
import { roleLabel } from "~/lib/auth/roles";
import { getCompanySettings } from "~/lib/company.server";
import { listAllCostCodes, listLibrary } from "~/lib/cost-library.server";
import {
  canonicalDraft,
  type Draft,
  type DraftLine,
  type DraftSection,
  draftOnReload,
  draftsEqual,
  draftTotals,
  editedAgoText,
  newClientKey,
  versionToDraft,
  withClientKeys,
} from "~/lib/estimates";
import {
  copyVersionToDraft,
  EstimateError,
  libraryLines,
  loadEstimate,
  loadVersion,
  saveDraft,
  saveTemplate,
  saveVersion,
} from "~/lib/estimates.server";
import { normalizeId } from "~/lib/ids";
import { formatLeadTime } from "~/lib/leads";
import { usePageRunning } from "~/lib/page-running";
import type { Route } from "./+types/office.leads.$leadId.estimate";

/** Whether an action's answer says the database changed (a draft saved before a refusal): then the page reloads. */
function committed(result: unknown): boolean {
  return typeof result === "object" && result !== null && "committed" in result && result.committed === true;
}

/**
 * Adding lines from the library only reads (prices copied): nothing to reload. A save that changed the draft and was
 * then refused (a version refused after the draft saved, a read-back that found the draft moved on) answers with an
 * error status, which the router wouldn't reload after; the page must, or it keeps a stamp the database has passed and
 * the next save says someone else changed it (final review I-1).
 */
export function shouldRevalidate({ formData, actionResult, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  if (formData?.get("intent") === "add-lines") return false;
  if (committed(actionResult)) return true;
  return defaultShouldRevalidate;
}

export function meta() {
  return [{ title: "Estimate · Command Center" }];
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const session = await requireArea(request, "office");
  const leadId = normalizeId(params.leadId);
  if (leadId === null) throw data("Lead not found", { status: 404, headers: session.headers });
  const loaded = await loadEstimate(session, leadId).catch((e: unknown) => {
    if (e instanceof EstimateError) throw data(e.message, { status: 409, headers: session.headers });
    throw e;
  });
  // No estimate yet: the lead's page is where one is started.
  if (loaded === null) throw redirect(`/office/leads/${leadId}`, { headers: session.headers });

  const versionParam = normalizeId(new URL(request.url).searchParams.get("version") ?? "");
  const { supabase } = session;
  const [lead, library, codes, settings, version] = await Promise.all([
    supabase.from("leads").select("description, customer_id").eq("id", leadId).maybeSingle(),
    listLibrary(session),
    listAllCostCodes(session),
    getCompanySettings(session),
    versionParam === null ? Promise.resolve(null) : loadVersion(session, versionParam),
  ]);
  if (lead.error !== null) throw lead.error;
  // Removed since the estimate was read: the same answer as a lead that was never there.
  if (lead.data === null) throw data("Lead not found", { status: 404, headers: session.headers });
  const customer = await supabase.from("customers").select("display_name").eq("id", lead.data.customer_id).maybeSingle();
  if (customer.error !== null) throw customer.error;
  if (customer.data === null) throw data("Lead not found", { status: 404, headers: session.headers });

  const savers = [...new Set(loaded.versions.flatMap((v) => (v.savedBy === null ? [] : [v.savedBy])))];
  const names =
    savers.length === 0 ? { data: [], error: null } : await supabase.from("profiles").select("id, display_name").in("id", savers);
  if (names.error !== null) throw names.error;
  const nameOf = new Map(names.data.map((p) => [p.id, p.display_name]));

  const codeLabel = new Map(codes.map((c) => [c.id, c.code]));
  const choices: LibraryChoice[] = [
    ...library.assemblies.rows.map(
      (a): LibraryChoice => ({ type: "assembly", id: a.id, name: a.name, unit: a.unit, itemCount: a.items.length, trade: a.trade }),
    ),
    ...library.items.rows.map(
      (i): LibraryChoice => ({
        type: "item",
        id: i.id,
        name: i.name,
        unit: i.unit,
        kindLabel: KIND_LABELS[i.kind],
        price: itemPriceText(i.unitCostCents, i.laborRole === null ? null : roleLabel(i.laborRole)),
        code: codeLabel.get(i.costCodeId) ?? null,
        trade: i.trade,
      }),
    ),
  ];
  // "Crew lead rate" on a line whose library item is priced from a labor rate (locked mockups Main, BuilderDesktop).
  const rateLabels = Object.fromEntries(
    library.items.rows.flatMap((i) => (i.laborRole === null ? [] : [[i.id, `${roleLabel(i.laborRole)} rate`] as const])),
  );
  const nowIso = new Date().toISOString();
  const draftSavedAt = loaded.estimate.draftSavedAt;

  return data(
    {
      leadId,
      leadDescription: lead.data.description,
      customerName: customer.data.display_name,
      loaded,
      draftEditedText: editedAgoText(draftSavedAt, nowIso) ?? formatLeadTime(draftSavedAt, settings.timezone),
      versions: loaded.versions.map((v) => ({
        ...v,
        savedByName: v.savedBy === null ? null : (nameOf.get(v.savedBy) ?? null),
        savedAtText: formatLeadTime(v.savedAt, settings.timezone),
      })),
      // A version opens read-only, and only one of this estimate's own.
      version: version !== null && version.estimateId === loaded.estimate.id ? version : null,
      choices,
      rateLabels,
      codes: codes.filter((c) => c.archivedAt === null).map((c) => ({ id: c.id, label: `${c.code} · ${c.name}` })),
      codeCodes: Object.fromEntries(codes.map((c) => [c.id, c.code])),
      trades: settings.trades,
    },
    { headers: session.headers },
  );
}

const intentSchema = z.discriminatedUnion("intent", [
  z.object({ intent: z.literal("save-draft"), draft: z.string(), expected: z.string() }),
  z.object({
    intent: z.literal("save-version"),
    draft: z.string(),
    expected: z.string(),
    dirty: z.enum(["0", "1"]),
    label: z.string().optional(),
  }),
  z.object({
    intent: z.literal("add-lines"),
    itemId: z.string().optional(),
    assemblyId: z.string().optional(),
    qtyMilli: z.coerce.number().int(),
  }),
  z.object({ intent: z.literal("copy-version"), versionId: z.string(), expected: z.string() }),
  // From the draft (with the stamp the screen shows) or from one saved version: one or the other.
  z
    .object({
      intent: z.literal("save-template"),
      name: z.string(),
      trade: z.string().optional(),
      expected: z.string().optional(),
      versionId: z.string().optional(),
    })
    .refine((v) => (v.expected === undefined) !== (v.versionId === undefined)),
]);

type Result = {
  intent: string;
  ok?: string;
  error?: string;
  lines?: DraftLine[];
  /** The draft was saved before the refusal: the page reloads onto what is stored now. */
  committed?: boolean;
};

/** The posted draft as the JSON the builder wrote, unchecked: saveDraft's Zod schema checks it before anything. */
function postedDraft(text: string): unknown {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null ? value : null;
  } catch {
    return null;
  }
}

export async function action({ request, params }: Route.ActionArgs) {
  const session = await requireArea(request, "office");
  const reply = (result: Result, status = 200) => data(result, { status, headers: session.headers });
  const form = Object.fromEntries(await request.formData());
  const parsed = intentSchema.safeParse(form);
  const intent = typeof form.intent === "string" ? form.intent : "";
  if (!parsed.success) return reply({ intent, error: "Reload the estimate and try again." }, 400);
  const input = parsed.data;
  const leadId = normalizeId(params.leadId);
  if (leadId === null) return reply({ intent, error: "That lead no longer exists. Reload the page." }, 404);
  // The estimate is found from the lead in the address, never from an id the page sends.
  const found = await session.supabase.from("estimates").select("id").eq("lead_id", leadId).maybeSingle();
  if (found.error !== null) throw found.error;
  if (found.data === null) return reply({ intent, error: "That estimate no longer exists. Reload the page." }, 404);
  const estimateId = found.data.id;
  // Set once a draft save has committed in this request: a later refusal then says so.
  let draftSaved = false;
  try {
    switch (input.intent) {
      case "save-draft": {
        const draft = postedDraft(input.draft);
        if (draft === null) return reply({ intent, error: "Reload the estimate and try again." }, 400);
        await saveDraft(session, estimateId, input.expected, draft);
        return reply({ intent, ok: "Draft saved." });
      }
      case "save-version": {
        let expected = input.expected;
        if (input.dirty === "1") {
          const draft = postedDraft(input.draft);
          if (draft === null) return reply({ intent, error: "Reload the estimate and try again." }, 400);
          expected = await saveDraft(session, estimateId, expected, draft);
          draftSaved = true;
        }
        const saved = await saveVersion(session, estimateId, expected, input.label);
        return reply({ intent, ok: `Version ${String(saved.number)} saved.` });
      }
      case "add-lines": {
        const lines = await libraryLines(session, { itemId: input.itemId, assemblyId: input.assemblyId, qtyMilli: input.qtyMilli });
        return reply({ intent, lines });
      }
      case "copy-version": {
        await copyVersionToDraft(session, input.versionId, input.expected);
        throw redirect(`/office/leads/${leadId}/estimate`, { headers: session.headers });
      }
      case "save-template": {
        await saveTemplate(session, {
          name: input.name,
          trade: input.trade ?? "",
          source:
            input.versionId !== undefined
              ? { from: "version", versionId: input.versionId }
              : { from: "estimate", estimateId, expected: input.expected ?? "" },
        });
        return reply({ intent, ok: "Template saved. Find it under Cost library · Templates." });
      }
    }
  } catch (error) {
    if (error instanceof EstimateError) {
      const changed = draftSaved || error.committed;
      return reply(
        changed
          ? {
              intent,
              committed: true,
              // The draft is saved; only the version was refused.
              error: draftSaved && !error.committed ? `Draft saved, but no version: ${error.message}` : error.message,
            }
          : { intent, error: error.message },
        409,
      );
    }
    throw error;
  }
}

const RELOAD = "Someone else changed this estimate. Reload to see it.";
/** Vercel refuses a request body over 4.5 MB (CLAUDE.md, Request bodies); the draft is checked in the browser first. */
const BODY_LIMIT_BYTES = 4_000_000;
const TOO_BIG = "This estimate is too large to save in one go. Split it into fewer lines or shorter notes.";

export default function EstimateBuilder({ loaderData }: Route.ComponentProps) {
  const { version } = loaderData;
  // The builder stays mounted across saves (it takes the database's new draft in itself, keeping anything typed
  // meanwhile); it starts over only for another estimate.
  return version === null ? <Builder key={loaderData.loaded.estimate.id} /> : <VersionView key={version.id} />;
}

/** The loader's data, shared by the builder and the read-only version view. */
function useEstimateData() {
  return useLoaderData<typeof loader>();
}

function ProblemAlert({ message }: { message: string }) {
  return (
    <div role="alert" className="flex items-center gap-3 border border-danger bg-danger/10 px-3 py-2.5">
      <span className="flex-1 text-[14px]">{message}</span>
      {message === RELOAD && (
        <a href="" className="inline-flex min-h-10 items-center border border-danger px-3 text-[14px] text-ink no-underline">
          Reload
        </a>
      )}
    </div>
  );
}

/**
 * The page header (locked mockups Main and BuilderDesktop). Phone: back to the lead, "Estimate · Dana Miller" and the
 * title, with the versions button. Desktop: the trail "Leads › Dana Miller › Estimate", the title, the draft's state
 * and the page's main buttons.
 */
function Header({ badge, phoneActions, desktopActions }: { badge: ReactNode; phoneActions?: ReactNode; desktopActions?: ReactNode }) {
  const { leadId, customerName, leadDescription } = useEstimateData();
  return (
    <div className="flex items-center gap-3 border-b border-line pb-3 lg:flex-wrap lg:gap-4">
      <Link
        to={`/office/leads/${leadId}`}
        aria-label="Back to the lead"
        className="flex size-11 shrink-0 items-center justify-center border border-line-strong text-accent hover:border-accent lg:hidden"
      >
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M15 5 8 12l7 7" />
        </svg>
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 lg:min-w-64">
        <span className="hud truncate text-[11px] text-ink-muted lg:hidden">Estimate · {customerName}</span>
        <nav aria-label="Breadcrumb" className="hud hidden text-[10px] text-ink-muted lg:block">
          <Link to="/office/leads" className="text-ink-muted hover:text-accent">
            Leads
          </Link>
          <span aria-hidden="true"> › </span>
          <Link to={`/office/leads/${leadId}`} className="text-ink-muted hover:text-accent">
            {customerName}
          </Link>
          <span aria-hidden="true"> › </span>
          <span aria-current="page">Estimate</span>
        </nav>
        <h1 className="m-0 truncate font-heading text-2xl font-normal italic lg:text-3xl">{leadDescription}</h1>
      </div>
      <div className="hidden lg:block">{badge}</div>
      {desktopActions !== undefined && <div className="hidden items-center gap-2 lg:flex">{desktopActions}</div>}
      {phoneActions}
    </div>
  );
}

type SaveButtonsProps = {
  draft: Draft;
  expected: string;
  dirty: boolean;
  busy: boolean;
  /** A line or a section name is still open: Save waits for Done or Cancel (final review I-3). */
  editing: boolean;
  onTooBig: () => void;
  /** The draft as posted, so the builder can tell its own save from someone else's when the page reloads. */
  onSubmitted: (draft: Draft) => void;
  layout: "phone" | "desktop";
};

/** Save draft and Save version: in the totals bar on a phone, in the page header on a desktop. */
function SaveButtons({ draft, expected, dirty, busy, editing, onTooBig, onSubmitted, layout }: SaveButtonsProps) {
  const json = JSON.stringify(canonicalDraft(draft));
  const check = (event: SyntheticEvent<HTMLFormElement>) => {
    // Form-encoded size: what the request body will be.
    if (encodeURIComponent(json).length > BODY_LIMIT_BYTES) {
      event.preventDefault();
      onTooBig();
      return;
    }
    onSubmitted(draft);
  };
  return (
    <Form method="post" onSubmit={check} className="flex gap-2">
      <input type="hidden" name="draft" value={json} />
      <input type="hidden" name="expected" value={expected} />
      <input type="hidden" name="dirty" value={dirty ? "1" : "0"} />
      <Button
        type="submit"
        name="intent"
        value="save-draft"
        variant="secondary"
        className={layout === "phone" ? "min-h-12 flex-1" : "min-h-11 px-4.5"}
        disabled={busy || editing || !dirty}
      >
        Save draft
      </Button>
      <Button
        type="submit"
        name="intent"
        value="save-version"
        variant="accent"
        className={layout === "phone" ? "panel-cut min-h-12 flex-1" : "panel-cut min-h-11 px-5.5"}
        disabled={busy || editing}
      >
        Save version
      </Button>
    </Form>
  );
}

/** Save as template from a button that opens the form in a dialog (the desktop header, the read-only version view). */
function TemplateDialog({
  source,
  idPrefix,
  waitForSave,
}: {
  source: { from: "draft"; expected: string } | { from: "version"; versionId: string };
  idPrefix: string;
  waitForSave: boolean;
}) {
  const { trades } = useEstimateData();
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="secondary" className="min-h-11">
          Save as template
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Save as template</DialogTitle>
        <DialogDescription>
          {source.from === "version" ? "This version's sections and lines become a template." : "The saved draft's sections and lines become a template."}
        </DialogDescription>
        <TemplateForm
          source={source}
          idPrefix={idPrefix}
          trades={trades}
          busy={navigation.state !== "idle"}
          waitForSave={waitForSave}
          message={result?.intent === "save-template" ? result : null}
          showTitle={false}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Whether the screen is a desktop (the builder keeps several sections open there; a phone keeps one). */
function isDesktop(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(min-width: 64rem)").matches;
}

function Builder() {
  const { loaded, versions, choices, codes, codeCodes, rateLabels, trades, draftEditedText } = useEstimateData();
  const { estimate, settings, readOnly } = loaded;
  // The draft is held in React: anything typed before the page runs in the browser would be wiped.
  const running = usePageRunning();
  const fixed = readOnly || !running;
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const [draft, setDraft] = useState<Draft>(() => withClientKeys(loaded.draft));
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(draft.sections.slice(0, 1).map((s) => s.clientKey ?? "")));
  const [editingSections, setEditingSections] = useState<ReadonlySet<string>>(new Set());
  // The draft stamp this screen last took in, and the draft it last posted (to recognise its own save).
  const [seenStamp, setSeenStamp] = useState(loaded.estimate.draftSavedAt);
  const [submitted, setSubmitted] = useState<Draft | null>(null);
  if (loaded.estimate.draftSavedAt !== seenStamp) {
    // The database has a newer draft. If it says what this screen shows, nothing changes. If it is this screen's own
    // save and the person has typed since, their edits stay on top of it (the stamp moves on with the page). Anything
    // else (another person's save, Start again from a version) replaces what the screen shows.
    setSeenStamp(loaded.estimate.draftSavedAt);
    setSubmitted(null);
    if (draftOnReload(draft, loaded.draft, submitted) === "take") {
      const fresh = withClientKeys(loaded.draft);
      setDraft(fresh);
      setOpen(new Set(fresh.sections.slice(0, 1).map((s) => s.clientKey ?? "")));
      setEditingSections(new Set());
    }
  }
  const [tooBig, setTooBig] = useState(false);
  const [library, setLibrary] = useState<{ section: string; option: number } | null>(null);
  const dirty = !draftsEqual(draft, loaded.draft);
  const editing = editingSections.size > 0;
  const totals = draftTotals(draft, settings.overheadBps);
  const latest = versions[0] ?? null;
  // Any move away from this draft (another page, or a version opened by its address) asks first (final review I-2).
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && !readOnly && (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search),
  );

  const reportEditing = useCallback((key: string, isEditing: boolean) => {
    setEditingSections((prev) => {
      if (prev.has(key) === isEditing) return prev;
      const next = new Set(prev);
      if (isEditing) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);
  const expand = (key: string) => {
    setOpen((prev) => (isDesktop() ? new Set([...prev, key]) : new Set([key, ...editingSections])));
  };
  const fold = (key: string) => {
    setOpen((prev) => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
  };
  const setSection = (key: string, section: DraftSection) => {
    setDraft((d) => ({ ...d, sections: d.sections.map((s) => (s.clientKey === key ? section : s)) }));
  };
  const addLines = useCallback(
    (lines: DraftLine[]) => {
      if (library === null) return;
      const keyed = lines.map((l) => ({ ...l, clientKey: newClientKey() }));
      setDraft((d) => ({
        ...d,
        sections: d.sections.map((s) =>
          s.clientKey !== library.section
            ? s
            : { ...s, options: s.options.map((o, oi) => (oi !== library.option ? o : { ...o, lines: [...o.lines, ...keyed] })) },
        ),
      }));
    },
    [library],
  );
  const closeLibrary = useCallback(() => {
    setLibrary(null);
  }, []);
  const target = (() => {
    if (library === null) return "";
    const s = draft.sections.find((x) => x.clientKey === library.section);
    const o = s?.options[library.option];
    return s === undefined ? "" : s.options.length > 1 && o !== undefined ? `${s.name} · ${o.name}` : s.name;
  })();
  const codeLabel = (id: string | null) => (id === null ? null : (codeCodes[id] ?? null));
  const rateLabel = (line: DraftLine) =>
    line.kind === "item" && line.sourceItemId !== null ? (rateLabels[line.sourceItemId] ?? null) : null;
  const message =
    result !== undefined && result.intent !== "add-lines" && result.intent !== "save-template" && result.intent !== "copy-version"
      ? result
      : null;
  const stateText = readOnly
    ? "The lead is won or lost, so the estimate can't change. Changes after a win are change orders."
    : dirty
      ? latest === null
        ? "Unsaved changes"
        : `Unsaved changes since version ${String(latest.number)}`
      : "All changes saved";
  const badgeText = readOnly
    ? "Read-only"
    : dirty
      ? latest === null
        ? "Draft · unsaved changes"
        : `Draft · unsaved changes since v${String(latest.number)}`
      : "Draft · all changes saved";
  const saveProps = {
    draft,
    expected: estimate.draftSavedAt,
    dirty,
    busy,
    editing,
    onTooBig: () => {
      setTooBig(true);
    },
    onSubmitted: (posted: Draft) => {
      setTooBig(false);
      setSubmitted(posted);
    },
  };

  // Folded sections side by side on a desktop (locked mockup BuilderDesktop): consecutive folded ones share a grid.
  const runs: { open: boolean; sections: DraftSection[] }[] = [];
  for (const section of draft.sections) {
    const isOpen = open.has(section.clientKey ?? "");
    const last = runs.at(-1);
    if (last !== undefined && !isOpen && !last.open) last.sections.push(section);
    else runs.push({ open: isOpen, sections: [section] });
  }
  const card = (section: DraftSection) => {
    const key = section.clientKey ?? "";
    return (
      <SectionCard
        key={key}
        section={section}
        sectionKey={key}
        open={open.has(key)}
        readOnly={readOnly}
        defaultMarkupBps={settings.defaultMarkupBps}
        codes={codes}
        codeLabel={codeLabel}
        rateLabel={rateLabel}
        onExpand={() => {
          expand(key);
        }}
        onFold={() => {
          fold(key);
        }}
        onChange={(next) => {
          setSection(key, next);
        }}
        onRemove={() => {
          setDraft((d) => ({ ...d, sections: d.sections.filter((s) => s.clientKey !== key) }));
          reportEditing(key, false);
          fold(key);
        }}
        onOpenLibrary={(option) => {
          setLibrary({ section: key, option });
        }}
        onEditingChange={reportEditing}
      />
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <Header
        badge={<span className="hud bg-accent px-2 py-0.5 text-[10px] text-accent-ink">{badgeText}</span>}
        desktopActions={
          <>
            <TemplateDialog source={{ from: "draft", expected: estimate.draftSavedAt }} idPrefix="header" waitForSave={dirty} />
            {!readOnly && <SaveButtons {...saveProps} layout="desktop" />}
          </>
        }
        phoneActions={
          <VersionsSheet
            versions={versions}
            latestNumber={latest?.number ?? null}
            expected={estimate.draftSavedAt}
            draftPriceCents={totals?.priceCents ?? null}
            draftEditedText={draftEditedText}
            dirty={dirty}
            readOnly={readOnly}
            busy={busy}
            copyMessage={result?.intent === "copy-version" ? result : null}
            templateMessage={result?.intent === "save-template" ? result : null}
            trades={trades}
          />
        }
      />
      <div className="flex flex-wrap items-center gap-2 lg:hidden">
        <span className="hud rounded-sm bg-accent px-1.5 text-[10px] leading-5 text-accent-ink">{readOnly ? "Read-only" : "Draft"}</span>
        <span className="text-[14px] text-ink-muted">{stateText}</span>
      </div>
      {readOnly && <p className="m-0 hidden text-[14px] text-ink-muted lg:block">{stateText}</p>}
      {message?.error !== undefined && <ProblemAlert message={message.error} />}
      {tooBig && <ProblemAlert message={TOO_BIG} />}
      {message?.ok !== undefined && <FormMessage tone="info">{message.ok}</FormMessage>}
      {editing && !readOnly && (
        <p className="m-0 text-[13px] text-ink-muted">Finish the line or section name you&apos;re editing (Done or Cancel) to save.</p>
      )}

      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-6">
        <div className="flex min-w-0 flex-col gap-3">
          {draft.sections.length === 0 && (
            <p className="m-0 border border-dashed border-line-strong px-4 py-6 text-center text-[15px] text-ink-muted">
              {readOnly ? "This estimate has no sections." : "Start with a section, like Cabinets or Demolition."}
            </p>
          )}
          {runs.map((run) =>
            run.open || run.sections.length === 1 ? (
              run.sections.map(card)
            ) : (
              <div key={`run-${run.sections[0]?.clientKey ?? ""}`} className="grid gap-3 lg:grid-cols-2">
                {run.sections.map(card)}
              </div>
            ),
          )}
          {!readOnly && (
            <TapButton
              onClick={() => {
                const key = newClientKey();
                setDraft((d) => ({
                  ...d,
                  sections: [
                    ...d.sections,
                    { name: "", recommendedOptionIndex: 0, options: [{ name: FIXED_SCOPE, lines: [] }], clientKey: key },
                  ],
                }));
                expand(key);
              }}
              className="flex min-h-12 items-center justify-center gap-2 border border-dashed border-line-strong text-[15px] text-accent hover:border-accent"
            >
              Add section
            </TapButton>
          )}
          <section aria-label="Estimate details" className="grid gap-3 lg:grid-cols-2">
            <div className="flex flex-col gap-1 lg:col-span-2">
              <label htmlFor="estimate-title" className="hud text-[11px] text-ink-muted">
                Estimate title
              </label>
              <Input
                id="estimate-title"
                value={draft.title}
                readOnly={fixed}
                onChange={(e) => {
                  setDraft((d) => ({ ...d, title: e.target.value }));
                }}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="estimate-exclusions" className="hud text-[11px] text-ink-muted">
                Exclusions
              </label>
              <Textarea
                id="estimate-exclusions"
                rows={3}
                value={draft.exclusions ?? ""}
                readOnly={fixed}
                onChange={(e) => {
                  setDraft((d) => ({ ...d, exclusions: e.target.value === "" ? null : e.target.value }));
                }}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="estimate-notes" className="hud text-[11px] text-ink-muted">
                Notes (office only)
              </label>
              <Textarea
                id="estimate-notes"
                rows={3}
                value={draft.notes ?? ""}
                readOnly={fixed}
                onChange={(e) => {
                  setDraft((d) => ({ ...d, notes: e.target.value === "" ? null : e.target.value }));
                }}
              />
            </div>
          </section>
        </div>
        <div className="contents lg:sticky lg:top-[calc(var(--titlebar-h)+1rem)] lg:flex lg:flex-col lg:gap-3.5">
          <TotalsBar
            totals={totals}
            overheadBps={settings.overheadBps}
            phoneActions={readOnly ? null : <SaveButtons {...saveProps} layout="phone" />}
          />
          <VersionsPanel versions={versions} latestNumber={latest?.number ?? null} dirty={dirty} />
        </div>
      </div>

      <AddFromLibrarySheet open={library !== null} target={target} choices={choices} onClose={closeLibrary} onAdd={addLines} />

      <Dialog
        open={blocker.state === "blocked"}
        onOpenChange={(isOpen) => {
          if (!isOpen && blocker.state === "blocked") blocker.reset();
        }}
      >
        <DialogContent>
          <DialogTitle>Leave without saving?</DialogTitle>
          <DialogDescription>Your changes to this estimate aren&apos;t saved yet.</DialogDescription>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                if (blocker.state === "blocked") blocker.reset();
              }}
            >
              Stay
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => {
                if (blocker.state === "blocked") blocker.proceed();
              }}
            >
              Leave
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function VersionView() {
  const { version, loaded } = useEstimateData();
  const navigation = useNavigation();
  const result = useActionData<typeof action>();
  if (version === null) return null;
  const draft = versionToDraft(version);
  const totals = draftTotals(draft, version.overheadBps);
  // Each line's cost code as it was when the version was saved (M-8), keyed for SectionCard.
  const snapshot = new Map(
    version.sections.flatMap((s) => s.options.flatMap((o) => o.lines.map((l) => [l.costCodeId ?? "", l.costCodeCode] as const))),
  );
  const problem = result?.intent === "copy-version" ? result.error : undefined;
  return (
    <div className="flex flex-col gap-4">
      <Header
        badge={<span className="hud border border-accent px-2 py-0.5 text-[10px] text-accent">Version {version.number} · read-only</span>}
      />
      <div className="flex flex-wrap items-center gap-2">
        <span className="hud rounded-sm border border-accent px-1.5 text-[10px] leading-5 text-accent lg:hidden">
          Version {version.number} · read-only
        </span>
        <span className="text-[14px] text-ink-muted">{version.label ?? "Saved versions never change."}</span>
        <Link
          to="?"
          className="ml-auto inline-flex min-h-11 items-center border border-line-strong px-3 text-[14px] text-ink hover:border-accent"
        >
          Back to the draft
        </Link>
        <TemplateDialog source={{ from: "version", versionId: version.id }} idPrefix="version" waitForSave={false} />
        {!loaded.readOnly && (
          // Send to homeowner (Phase 3B): the Send form lives on the lead panel, opened on this version.
          <Link
            to={`/office/leads/${loaded.estimate.leadId}?send=${version.id}`}
            className="panel-cut inline-flex min-h-11 items-center bg-accent px-4 text-[14px] font-semibold text-accent-ink no-underline"
          >
            Send to homeowner
          </Link>
        )}
        {!loaded.readOnly && (
          <Form method="post">
            <input type="hidden" name="intent" value="copy-version" />
            <input type="hidden" name="versionId" value={version.id} />
            <input type="hidden" name="expected" value={loaded.estimate.draftSavedAt} />
            <Button type="submit" variant="secondary" className="min-h-11" disabled={navigation.state !== "idle"}>
              Start again from this
            </Button>
          </Form>
        )}
      </div>
      {problem !== undefined && <ProblemAlert message={problem} />}
      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start lg:gap-6">
        <div className="flex min-w-0 flex-col gap-3">
          <p className="m-0 text-[15px]">
            <span className="hud mr-2 text-[11px] text-ink-muted">Title</span>
            {draft.title}
          </p>
          {draft.sections.map((section, index) => (
            <SectionCard
              key={index}
              section={section}
              sectionKey={`v${String(index)}`}
              open
              canFold={false}
              readOnly
              defaultMarkupBps={version.defaultMarkupBps}
              codes={[]}
              codeLabel={(id) => (id === null ? null : (snapshot.get(id) ?? null))}
              rateLabel={() => null}
              onExpand={() => undefined}
              onFold={() => undefined}
              onChange={() => undefined}
              onRemove={() => undefined}
              onOpenLibrary={() => undefined}
              onEditingChange={() => undefined}
            />
          ))}
          {draft.exclusions !== null && (
            <div className="flex flex-col gap-1">
              <span className="hud text-[11px] text-ink-muted">Exclusions</span>
              <p className="m-0 whitespace-pre-line text-[15px]">{draft.exclusions}</p>
            </div>
          )}
          {draft.notes !== null && (
            <div className="flex flex-col gap-1">
              <span className="hud text-[11px] text-ink-muted">Notes (office only)</span>
              <p className="m-0 whitespace-pre-line text-[15px]">{draft.notes}</p>
            </div>
          )}
        </div>
        <TotalsBar totals={totals} overheadBps={version.overheadBps} phoneActions={null} />
      </div>
    </div>
  );
}
