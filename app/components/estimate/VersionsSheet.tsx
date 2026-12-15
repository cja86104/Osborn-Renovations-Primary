import { Form, Link } from "react-router";
import { Button } from "~/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "~/components/ui/sheet";
import type { VersionSummary } from "~/lib/estimates";
import { formatCents } from "~/lib/money";
import { cn } from "~/lib/utils";
import { TemplateForm } from "./TemplateForm";

export type VersionRow = VersionSummary & { savedByName: string | null; savedAtText: string };

type Message = { ok?: string; error?: string } | null;

type VersionsSheetProps = {
  versions: VersionRow[];
  latestNumber: number | null;
  /** The draft stamp the screen shows, sent with Start again and Save as template. */
  expected: string;
  /** The draft's recommended price now, and when it was last saved ("edited 4 min ago"). */
  draftPriceCents: number | null;
  draftEditedText: string;
  dirty: boolean;
  readOnly: boolean;
  busy: boolean;
  copyMessage: Message;
  templateMessage: Message;
  trades: string[];
};

const RELOAD = "Someone else changed this estimate. Reload to see it.";

function Problem({ message }: { message: Message }) {
  if (message?.error === undefined) return null;
  return (
    <div role="alert" className="flex items-center gap-3 border border-danger bg-danger/10 px-3 py-2.5">
      <span className="flex-1 text-[14px]">{message.error}</span>
      {message.error === RELOAD && (
        <a href="" className="inline-flex min-h-10 items-center border border-danger px-3 text-[14px] text-ink no-underline">
          Reload
        </a>
      )}
    </div>
  );
}

/** "v2" in its square: the latest version's in gold, older ones muted (mockups Versions and BuilderDesktop). */
function VersionBadge({ number, latest }: { number: number; latest: boolean }) {
  return (
    <span
      className={cn(
        "tabular flex size-9 shrink-0 items-center justify-center border font-hud text-[14px] font-semibold",
        latest ? "border-accent text-accent" : "border-line text-ink-muted",
      )}
    >
      v{number}
    </span>
  );
}

/** An Open link, or while the draft has unsaved changes a disabled one (opening a version would leave the draft). */
function OpenLink({ id, dirty, className }: { id: string; dirty: boolean; className: string }) {
  if (dirty)
    return (
      <span aria-disabled="true" className={cn(className, "cursor-not-allowed opacity-50")}>
        Open
      </span>
    );
  return (
    <Link to={`?version=${id}`} className={className}>
      Open
    </Link>
  );
}

/**
 * Versions on a phone (locked mockup Versions): the draft with its recommended price and when it was edited, then
 * each saved version newest first with who saved it, when and its recommended total. A version opens read-only;
 * Start again copies it into the draft. Save as template sits at the bottom.
 */
export function VersionsSheet({
  versions,
  latestNumber,
  expected,
  draftPriceCents,
  draftEditedText,
  dirty,
  readOnly,
  busy,
  copyMessage,
  templateMessage,
  trades,
}: VersionsSheetProps) {
  return (
    <Sheet>
      <SheetTrigger
        aria-label={`${latestNumber === null ? "Versions" : `v${String(latestNumber)}`}, open versions`}
        className="inline-flex min-h-11 shrink-0 items-center gap-1.5 border border-line-strong px-3 text-[14px] text-ink hover:border-accent lg:hidden">
        <svg viewBox="0 0 24 24" className="size-4 text-accent" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M12 7v5l3 2M4 12a8 8 0 1 0 2.3-5.7M4 4v4h4" />
        </svg>
        {latestNumber === null ? "Versions" : `v${String(latestNumber)}`}
      </SheetTrigger>
      <SheetContent data-theme="command" className="overflow-y-auto bg-(--cc-deep) text-ink">
        <SheetTitle className="m-0 font-heading text-2xl font-semibold">Versions</SheetTitle>
        <SheetDescription className="m-0 text-[14px] text-ink-muted">
          Saved versions never change. A version opens read-only; to change it, start again from it.
        </SheetDescription>
        <ul className="m-0 list-none border-t border-line p-0">
          <li className="flex flex-col gap-0.5 border-b border-line bg-(--cc-raised) px-3 py-2.5">
            <span className="flex items-center gap-2">
              <span className="text-[15px] font-semibold">Draft</span>
              {dirty && (
                <span className="hud rounded-sm bg-accent px-1.5 text-[10px] leading-5 text-accent-ink">Unsaved changes</span>
              )}
            </span>
            <span className="tabular font-hud text-[12px] text-ink-muted">
              Recommended {draftPriceCents === null ? "—" : formatCents(draftPriceCents)} · edited {draftEditedText}
            </span>
          </li>
          {versions.length === 0 && <li className="px-3 py-3 text-[14px] text-ink-muted">No versions saved yet.</li>}
          {versions.map((v) => (
            <li key={v.id} className="flex flex-col gap-2 border-b border-line px-3 py-2.5">
              <div className="flex items-center gap-3">
                <VersionBadge number={v.number} latest={v.number === latestNumber} />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="text-[15px] font-semibold [overflow-wrap:anywhere]">{v.label ?? `Version ${String(v.number)}`}</span>
                  <span className="tabular font-hud text-[12px] text-ink-muted">
                    {v.savedAtText}
                    {v.savedByName !== null && ` · ${v.savedByName}`} · {formatCents(v.priceCents)}
                  </span>
                </div>
              </div>
              <div className="flex gap-2">
                <OpenLink
                  id={v.id}
                  dirty={dirty}
                  className="inline-flex min-h-11 flex-1 items-center justify-center border border-line-strong text-[14px] text-ink hover:border-accent"
                />
                {!readOnly && (
                  <Form method="post" className="flex flex-[1.6]">
                    <input type="hidden" name="intent" value="copy-version" />
                    <input type="hidden" name="versionId" value={v.id} />
                    <input type="hidden" name="expected" value={expected} />
                    <Button
                      type="submit"
                      variant="secondary"
                      className="min-h-11 w-full"
                      disabled={busy || dirty}
                      aria-label={`Start again from version ${String(v.number)}`}
                    >
                      Start again from this
                    </Button>
                  </Form>
                )}
              </div>
            </li>
          ))}
        </ul>
        {dirty && (
          <p className="m-0 text-[13px] text-ink-muted">
            Save the draft first to open a version, start again from one or save a template.
          </p>
        )}
        <Problem message={copyMessage} />
        <div className="mt-auto border-t border-line-strong pt-3">
          <TemplateForm
            source={{ from: "draft", expected }}
            idPrefix="sheet"
            trades={trades}
            busy={busy}
            waitForSave={dirty}
            message={templateMessage}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** Versions beside the totals on a desktop (locked mockup BuilderDesktop): each saved version with Open. */
export function VersionsPanel({ versions, latestNumber, dirty }: { versions: VersionRow[]; latestNumber: number | null; dirty: boolean }) {
  return (
    <section aria-labelledby="versions-panel" className="panel-cut hidden border border-line-strong bg-surface/90 lg:block">
      <h2 id="versions-panel" className="m-0 border-b border-line px-3.5 py-3 font-heading text-lg font-semibold">
        Versions
      </h2>
      <ul className="m-0 list-none p-0">
        {versions.length === 0 && <li className="px-3.5 py-3 text-[14px] text-ink-muted">No versions saved yet.</li>}
        {versions.map((v) => (
          <li key={v.id} className="flex items-center gap-2.5 border-b border-line px-3.5 py-2.5 last:border-b-0">
            <VersionBadge number={v.number} latest={v.number === latestNumber} />
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="text-[14px] font-semibold [overflow-wrap:anywhere]">{v.label ?? `Version ${String(v.number)}`}</span>
              <span className="tabular font-hud text-[12px] text-ink-muted">
                {v.savedAtText}
                {v.savedByName !== null && ` · ${v.savedByName}`} · {formatCents(v.priceCents)}
              </span>
            </div>
            <OpenLink id={v.id} dirty={dirty} className="text-[13px] text-accent" />
          </li>
        ))}
      </ul>
      {dirty && versions.length > 0 && (
        <p className="m-0 border-t border-line px-3.5 py-2.5 text-[12px] text-ink-muted">Save the draft first to open a version.</p>
      )}
    </section>
  );
}

