import { Form } from "react-router";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";

type TemplateFormProps = {
  /** The draft at the stamp the screen shows, or one saved version (which never changes). */
  source: { from: "draft"; expected: string } | { from: "version"; versionId: string };
  /** Field ids must be unique on the page: one prefix per place the form shows. */
  idPrefix: string;
  trades: string[];
  busy: boolean;
  /** Unsaved changes: a template is the saved draft, so this waits for Save draft. */
  waitForSave: boolean;
  message: { ok?: string; error?: string } | null;
  showTitle?: boolean;
};

/**
 * Save as template (locked mockup Versions; spec §5.7): a name and a trade, with the note that templates are shared
 * company records (Chris, 14 Dec 2026). From the draft or a saved version, also on a won or lost lead's estimate.
 */
export function TemplateForm({ source, idPrefix, trades, busy, waitForSave, message, showTitle = true }: TemplateFormProps) {
  return (
    <Form method="post" className="flex flex-col gap-2">
      <input type="hidden" name="intent" value="save-template" />
      {source.from === "draft" ? (
        <input type="hidden" name="expected" value={source.expected} />
      ) : (
        <input type="hidden" name="versionId" value={source.versionId} />
      )}
      {showTitle && <h3 className="m-0 font-heading text-lg font-semibold">Save as template</h3>}
      <label htmlFor={`${idPrefix}-template-name`} className="hud text-[11px] text-ink-muted">
        Template name
      </label>
      <Input id={`${idPrefix}-template-name`} name="name" required autoComplete="off" />
      <label htmlFor={`${idPrefix}-template-trade`} className="hud text-[11px] text-ink-muted">
        Trade
      </label>
      <select
        id={`${idPrefix}-template-trade`}
        name="trade"
        defaultValue=""
        className="h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-base text-ink"
      >
        <option value="">Any trade</option>
        {trades.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </select>
      <p className="m-0 text-[13px] text-accent">Templates are shared company records: leave out names and addresses.</p>
      {waitForSave && <p className="m-0 text-[13px] text-ink-muted">Save the draft first to save it as a template.</p>}
      {message?.error !== undefined && <FormMessage tone="error">{message.error}</FormMessage>}
      {message?.ok !== undefined && <FormMessage tone="info">{message.ok}</FormMessage>}
      <Button type="submit" variant="accent" className="panel-cut min-h-12" disabled={busy || waitForSave}>
        Save template
      </Button>
    </Form>
  );
}
