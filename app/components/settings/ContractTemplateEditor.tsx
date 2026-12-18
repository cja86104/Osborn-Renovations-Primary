import { useEffect, useId, useRef, useState } from "react";
import { Form } from "react-router";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import { cn } from "~/lib/utils";

/**
 * A section as the editor holds it: `clientKey` names the row on screen only (React key and field ids); `key` is the
 * stored one (null when new). Rows from the server are `s-<position>` and added rows `n-<count>`, counted per editor,
 * so the server's markup and the browser's agree and no two rows share an id.
 */
type Row = { clientKey: string; key: string | null; title: string; text: string; initial: boolean };
export type EditorSection = { key: string | null; title: string; text: string; initial: boolean };

const blankRow = (clientKey: string): Row => ({ clientKey, key: null, title: "", text: "", initial: false });

const ICON = "flex size-11 items-center justify-center border border-line text-ink-muted hover:border-accent hover:text-ink";

function Chevron({ up }: { up: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d={up ? "m6 15 6-6 6 6" : "m6 9 6 6 6-6"} />
    </svg>
  );
}

/**
 * Settings · Terms · Contract template (locked mockup Template, spec 2026-12-17 §6): the owner's wording as sections,
 * each with a title, its text and Initial here; add, remove and reorder. Saving makes a new version
 * (save_contract_template); contracts already sent keep the version they were sent with.
 */
export function ContractTemplateEditor({
  sections,
  nextNumber,
  busy,
  error,
  ok,
}: {
  sections: EditorSection[];
  nextNumber: number;
  busy: boolean;
  error: string | null;
  ok: string | null;
}) {
  const idBase = useId();
  const added = useRef(0);
  const nextAdded = () => `n-${String((added.current += 1))}`;
  const [rows, setRows] = useState<Row[]>(() =>
    sections.length === 0 ? [blankRow("s-0")] : sections.map((s, i) => ({ ...s, clientKey: `s-${String(i)}` })),
  );
  const fieldId = (row: Row, field: "title" | "text") => `${idBase}-${row.clientKey}-${field}`;
  // The fields are held in React state: anything typed before the page runs in the browser would be wiped by the first
  // re-render, so the editor stays disabled until then (as the proposal page's buttons do).
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setReady(true);
  }, []);
  const update = (clientKey: string, change: Partial<Row>) => {
    setRows((current) => current.map((r) => (r.clientKey === clientKey ? { ...r, ...change } : r)));
  };
  const move = (index: number, by: -1 | 1) => {
    setRows((current) => {
      const next = [...current];
      const [row] = next.splice(index, 1);
      if (row !== undefined) next.splice(index + by, 0, row);
      return next;
    });
  };
  const payload = JSON.stringify(rows.map(({ key, title, text, initial }) => ({ key, title, text, initial })));

  return (
    <Form method="post" className="flex flex-col gap-4">
      <input type="hidden" name="intent" value="template" />
      <input type="hidden" name="sections" value={payload} />
      <fieldset disabled={!ready} className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
        <ol className="m-0 flex list-none flex-col gap-3 p-0">
          {rows.map((row, i) => {
            const n = String(i + 1);
            return (
              <li
                key={row.clientKey}
                className={cn(
                  "panel-cut grid gap-3 border bg-surface p-3 sm:grid-cols-[3rem_minmax(0,1fr)_12rem]",
                  row.initial ? "border-accent" : "border-line-strong",
                )}
              >
                <div className="flex items-center gap-1.5 sm:flex-col">
                  <span className="tabular text-[18px] text-accent">{n}</span>
                  {i > 0 && (
                    <button type="button" aria-label={`Move section ${n} up`} className={ICON} onClick={() => { move(i, -1); }}>
                      <Chevron up />
                    </button>
                  )}
                  {i < rows.length - 1 && (
                    <button type="button" aria-label={`Move section ${n} down`} className={ICON} onClick={() => { move(i, 1); }}>
                      <Chevron up={false} />
                    </button>
                  )}
                </div>
                <div className="flex min-w-0 flex-col gap-2">
                  <label htmlFor={fieldId(row, "title")} className="sr-only">{`Section ${n} title`}</label>
                  <Input
                    id={fieldId(row, "title")}
                    value={row.title}
                    placeholder="Section title"
                    onChange={(e) => {
                      update(row.clientKey, { title: e.target.value });
                    }}
                    className="font-semibold"
                  />
                  <label htmlFor={fieldId(row, "text")} className="sr-only">{`Section ${n} text`}</label>
                  <Textarea
                    id={fieldId(row, "text")}
                    rows={4}
                    value={row.text}
                    placeholder="Your wording for this section"
                    onChange={(e) => {
                      update(row.clientKey, { text: e.target.value });
                    }}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <label
                    className={cn(
                      "flex min-h-11 items-center gap-2.5 border px-3 text-[14px]",
                      row.initial ? "border-accent bg-(--cc-raised) font-semibold" : "border-line text-ink-muted",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={row.initial}
                      onChange={(e) => {
                        update(row.clientKey, { initial: e.target.checked });
                      }}
                      className="size-4.5 accent-(--color-accent)"
                      aria-label={`Initial here, section ${n}`}
                    />
                    Initial here
                  </label>
                  {rows.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setRows((current) => current.filter((r) => r.clientKey !== row.clientKey));
                      }}
                    >
                      {`Remove section ${n}`}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
        <button
          type="button"
          className="min-h-12 border border-dashed border-line-strong text-[15px] text-ink hover:border-accent"
          onClick={() => {
            const clientKey = nextAdded();
            setRows((current) => [...current, blankRow(clientKey)]);
          }}
        >
          Add section
        </button>
        {error !== null && <FormMessage tone="error">{error}</FormMessage>}
        {ok !== null && <FormMessage tone="info">{ok}</FormMessage>}
        <Button type="submit" className="self-start" disabled={busy}>
          {busy ? "Saving…" : `Save as version ${String(nextNumber)}`}
        </Button>
      </fieldset>
    </Form>
  );
}
