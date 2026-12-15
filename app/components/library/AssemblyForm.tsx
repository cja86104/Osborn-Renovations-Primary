import { useState } from "react";
import { Form } from "react-router";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import type { LibraryAssembly } from "~/lib/cost-library";
import { UNIT_LABELS, UNITS } from "~/lib/estimate-math";
import { quantityText } from "~/lib/estimates";
import { Field, selectClass } from "./LibraryParts";

type Row = { key: number; itemId: string; quantity: string };
type ItemChoice = {
  id: string;
  name: string;
  unitLabel: string;
  archived: boolean;
};

type AssemblyFormProps = {
  assembly: LibraryAssembly | null;
  /** Current items to pick from, plus any archived item this assembly already holds (it may stay; 0035). */
  items: ItemChoice[];
  trades: string[];
  busy: boolean;
  error?: string;
  onCancel: () => void;
};

/**
 * Add and Edit an assembly: what it is sold by (its unit) and the items one unit of it holds, each with a quantity
 * per unit. Adding the assembly to an estimate at quantity N copies each item at quantity × N (spec §5).
 */
export function AssemblyForm({
  assembly,
  items,
  trades,
  busy,
  error,
  onCancel,
}: AssemblyFormProps) {
  const [rows, setRows] = useState<Row[]>(() =>
    assembly === null || assembly.items.length === 0
      ? [{ key: 0, itemId: "", quantity: "1" }]
      : assembly.items.map((it, i) => ({
          key: i,
          itemId: it.costItemId,
          quantity: quantityText(it.qtyPerUnitMilli),
        })),
  );
  const [nextKey, setNextKey] = useState(rows.length);
  const prefix =
    assembly === null ? "add-assembly" : `edit-assembly-${assembly.id}`;
  const update = (key: number, change: Partial<Row>) => {
    setRows((current) =>
      current.map((r) => (r.key === key ? { ...r, ...change } : r)),
    );
  };
  const tradeChoices =
    assembly?.trade !== null &&
    assembly?.trade !== undefined &&
    !trades.includes(assembly.trade)
      ? [...trades, assembly.trade]
      : trades;

  return (
    <Form method="post" preventScrollReset className="flex flex-col gap-4">
      <input type="hidden" name="intent" value="assembly" />
      {assembly !== null && (
        <input type="hidden" name="id" value={assembly.id} />
      )}
      <Field id={`${prefix}-name`} label="Name">
        <Input
          id={`${prefix}-name`}
          name="name"
          required
          autoComplete="off"
          defaultValue={assembly?.name ?? ""}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id={`${prefix}-unit`} label="Sold by">
          <select
            id={`${prefix}-unit`}
            name="unit"
            defaultValue={assembly?.unit ?? "each"}
            className={selectClass}
          >
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {UNIT_LABELS[u]}
              </option>
            ))}
          </select>
        </Field>
        <Field id={`${prefix}-trade`} label="Trade">
          <select
            id={`${prefix}-trade`}
            name="trade"
            defaultValue={assembly?.trade ?? ""}
            className={selectClass}
          >
            <option value="">Any trade</option>
            {tradeChoices.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="hud mb-1.5 p-0 text-[11px] text-ink-muted">
          Items in one unit
        </legend>
        {rows.map((row, index) => {
          const n = String(index + 1);
          return (
            <div
              key={row.key}
              className="grid grid-cols-[minmax(0,1fr)_6.5rem_auto] items-end gap-2"
            >
              <div className="flex min-w-0 flex-col gap-1">
                <label
                  htmlFor={`${prefix}-item-${String(row.key)}`}
                  className="sr-only"
                >
                  Item {n}
                </label>
                <select
                  id={`${prefix}-item-${String(row.key)}`}
                  name="itemId"
                  required
                  value={row.itemId}
                  onChange={(e) => {
                    update(row.key, { itemId: e.target.value });
                  }}
                  className={selectClass}
                >
                  <option value="" disabled>
                    Pick an item
                  </option>
                  {items.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name} · {it.unitLabel}
                      {it.archived ? " (archived)" : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label
                  htmlFor={`${prefix}-qty-${String(row.key)}`}
                  className="sr-only"
                >
                  Quantity per unit {n}
                </label>
                <Input
                  id={`${prefix}-qty-${String(row.key)}`}
                  name="quantity"
                  inputMode="decimal"
                  required
                  value={row.quantity}
                  onChange={(e) => {
                    update(row.key, { quantity: e.target.value });
                  }}
                />
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remove item ${n}`}
                disabled={rows.length === 1}
                onClick={() => {
                  setRows((current) =>
                    current.filter((r) => r.key !== row.key),
                  );
                }}
              >
                <svg
                  viewBox="0 0 24 24"
                  className="size-5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  aria-hidden="true"
                >
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </Button>
            </div>
          );
        })}
        <Button
          type="button"
          variant="secondary"
          className="self-start"
          onClick={() => {
            setRows((current) => [
              ...current,
              { key: nextKey, itemId: "", quantity: "1" },
            ]);
            setNextKey((k) => k + 1);
          }}
        >
          Add an item
        </Button>
      </fieldset>
      <Field id={`${prefix}-description`} label="Description (optional)">
        <Textarea
          id={`${prefix}-description`}
          name="description"
          rows={2}
          defaultValue={assembly?.description ?? ""}
        />
      </Field>
      {error !== undefined && <FormMessage tone="error">{error}</FormMessage>}
      <div className="flex gap-2">
        <Button
          type="button"
          variant="secondary"
          className="flex-1"
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          variant="accent"
          className="panel-cut flex-[2]"
          disabled={busy}
        >
          Save assembly
        </Button>
      </div>
    </Form>
  );
}
