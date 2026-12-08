import type { ReactNode } from "react";

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1.5">
        <h1>{title}</h1>
        {description !== undefined && <p className="max-w-[60ch] text-ink-muted">{description}</p>}
      </div>
      {actions}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line-strong bg-surface/60 px-6 py-10 text-center">
      <p className="font-display text-2xl">{title}</p>
      {children !== undefined && <div className="mx-auto mt-2 max-w-[48ch] text-ink-muted">{children}</div>}
    </div>
  );
}
