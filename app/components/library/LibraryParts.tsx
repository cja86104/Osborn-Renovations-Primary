import type { ReactNode } from "react";
import { cn } from "~/lib/utils";

/** The library's form labels: small HUD capitals over each field, as in the locked mockups (Phase 3A). */
export function FieldLabel({
  htmlFor,
  children,
}: {
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <label htmlFor={htmlFor} className="hud text-[11px] text-ink-muted">
      {children}
    </label>
  );
}

/** One labelled field with its own error line (aria-describedby when there is one). */
export function Field({
  id,
  label,
  error,
  hint,
  className,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children}
      {hint !== undefined && (
        <span className="text-[13px] text-ink-muted">{hint}</span>
      )}
      {error !== undefined && (
        <span id={`${id}-error`} className="text-[13px] text-danger">
          {error}
        </span>
      )}
    </div>
  );
}

/** A native select styled like the app's inputs (native so phones show their own picker). */
export const selectClass =
  "h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-base text-ink aria-invalid:border-danger disabled:cursor-not-allowed disabled:opacity-60";

/** Archived tag on a row shown under Show archived. */
export function ArchivedTag() {
  return (
    <span className="hud inline-flex items-center rounded-sm border border-line px-1.5 text-[10px] text-ink-muted">
      Archived
    </span>
  );
}
