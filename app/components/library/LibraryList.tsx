import type { ReactNode } from "react";
import { Form } from "react-router";
import { Button } from "~/components/ui/button";
import { ArchivedTag } from "./LibraryParts";

export type LibraryRow = {
  id: string;
  /** Row title, also used to name its buttons ("Edit Tile saw"). */
  name: string;
  meta: ReactNode;
  amount?: ReactNode;
  amountNote?: ReactNode;
  archived: boolean;
};

type LibraryListProps = {
  rows: LibraryRow[];
  /** What the archive and restore intents act on. */
  what: "item" | "assembly" | "code";
  busy: boolean;
  /** The row being edited, shown as its form in place of the row. */
  editingId: string | null;
  renderEdit: (id: string) => ReactNode;
  onEdit: (id: string) => void;
  messageFor: (id: string) => ReactNode;
};

/**
 * One list of the Cost library (locked mockup Library): each row names the thing, what it is and its price, with
 * Edit and Archive (Restore under Show archived). Archiving keeps the row on every estimate and assembly that has it.
 */
export function LibraryList({
  rows,
  what,
  busy,
  editingId,
  renderEdit,
  onEdit,
  messageFor,
}: LibraryListProps) {
  return (
    <ul className="m-0 list-none border-t border-line p-0">
      {rows.map((row) => (
        <li key={row.id} className="border-b border-line">
          {editingId === row.id ? (
            <div className="px-1 py-3">{renderEdit(row.id)}</div>
          ) : (
            <div className="flex flex-col gap-2 px-1 py-2.5">
              <div className="flex items-start gap-3">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex flex-wrap items-center gap-2 text-[15px] font-semibold [overflow-wrap:anywhere]">
                    {row.name}
                    {row.archived && <ArchivedTag />}
                  </span>
                  <span className="text-[13px] text-ink-muted">{row.meta}</span>
                </div>
                {row.amount !== undefined && (
                  <div className="flex flex-col items-end text-right">
                    <span className="tabular font-hud text-[14px]">
                      {row.amount}
                    </span>
                    {row.amountNote !== undefined && (
                      <span className="text-[12px] text-ink-muted">
                        {row.amountNote}
                      </span>
                    )}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!row.archived && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    aria-label={`Edit ${row.name}`}
                    // Not between a save and the reload after it: the form would open on the old values.
                    disabled={busy}
                    onClick={() => {
                      onEdit(row.id);
                    }}
                  >
                    Edit
                  </Button>
                )}
                <Form method="post" preventScrollReset>
                  <input
                    type="hidden"
                    name="intent"
                    value={row.archived ? "restore" : "archive"}
                  />
                  <input type="hidden" name="what" value={what} />
                  <input type="hidden" name="id" value={row.id} />
                  <Button
                    type="submit"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    aria-label={`${row.archived ? "Restore" : "Archive"} ${row.name}`}
                  >
                    {row.archived ? "Restore" : "Archive"}
                  </Button>
                </Form>
                {messageFor(row.id)}
              </div>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
