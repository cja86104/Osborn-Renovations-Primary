import { useState } from "react";
import { Form } from "react-router";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import { roleLabel } from "~/lib/auth/roles";
import {
  type CostCode,
  LABOR_ROLES,
  type LaborRole,
  type LibraryItem,
} from "~/lib/cost-library";
import {
  ITEM_KINDS,
  type ItemKind,
  UNIT_LABELS,
  UNITS,
} from "~/lib/estimate-math";
import { formatCents } from "~/lib/money";
import { cn } from "~/lib/utils";
import { Field, FieldLabel, selectClass } from "./LibraryParts";

export const KIND_LABELS: Record<ItemKind, string> = {
  material: "Material",
  labor: "Labor",
  subcontract: "Subcontract",
  equipment: "Equipment",
  permit_fee: "Permit or fee",
};

/** Typed money and percents for an existing item's fields (the server reads them back with its own parsers). */
const dollars = (cents: number) => (cents / 100).toFixed(2);
const percent = (bps: number) =>
  bps % 100 === 0 ? String(bps / 100) : (bps / 100).toFixed(2);

type ItemFormProps = {
  item: LibraryItem | null;
  costCodes: CostCode[];
  trades: string[];
  laborRates: Record<LaborRole, number | null>;
  defaultMarkupBps: number | null;
  busy: boolean;
  error?: string;
  onCancel: () => void;
};

/**
 * Add item and Edit item (locked mockup ItemForm): kind, name, a labor rate for labor (then the unit is hour and no
 * cost is typed), unit, unit cost, markup (blank = company default), cost code (required) and trade. Limits and the
 * pairing rules are checked on the server (Zod, then 0035); nothing here is the last word.
 */
export function ItemForm({
  item,
  costCodes,
  trades,
  laborRates,
  defaultMarkupBps,
  busy,
  error,
  onCancel,
}: ItemFormProps) {
  const [kind, setKind] = useState<ItemKind>(item?.kind ?? "material");
  const [role, setRole] = useState<LaborRole | "">(item?.laborRole ?? "");
  const pricedFromRate = kind === "labor" && role !== "";
  const prefix = item === null ? "add-item" : `edit-item-${item.id}`;
  const id = (name: string) => `${prefix}-${name}`;
  // Codes to offer: current ones, plus the archived one this item already has (an item keeps its code).
  const codes = costCodes.filter(
    (c) => c.archivedAt === null || c.id === item?.costCodeId,
  );
  const tradeChoices =
    item?.trade !== null &&
    item?.trade !== undefined &&
    !trades.includes(item.trade)
      ? [...trades, item.trade]
      : trades;

  return (
    <Form method="post" preventScrollReset className="flex flex-col gap-4">
      <input type="hidden" name="intent" value="item" />
      {item !== null && <input type="hidden" name="id" value={item.id} />}
      <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
        <legend className="hud mb-1.5 p-0 text-[11px] text-ink-muted">
          Kind
        </legend>
        <div className="grid grid-cols-3 gap-1.5">
          {ITEM_KINDS.map((k) => (
            <label
              key={k}
              className={cn(
                "flex min-h-11 cursor-pointer items-center justify-center border px-2 text-center text-[14px] has-focus-visible:outline-2 has-focus-visible:outline-accent",
                k === "permit_fee" && "col-span-2",
                kind === k
                  ? "border-accent bg-accent/15 font-semibold text-ink"
                  : "border-line text-ink-muted",
              )}
            >
              <input
                type="radio"
                name="kind"
                value={k}
                checked={kind === k}
                onChange={() => {
                  setKind(k);
                  if (k !== "labor") setRole("");
                }}
                className="sr-only"
              />
              {KIND_LABELS[k]}
            </label>
          ))}
        </div>
      </fieldset>
      <Field id={id("name")} label="Name">
        <Input
          id={id("name")}
          name="name"
          required
          defaultValue={item?.name ?? ""}
          autoComplete="off"
        />
      </Field>
      {kind === "labor" && (
        <div className="panel-cut flex flex-col gap-1.5 border border-line-strong bg-surface/90 p-3">
          <FieldLabel htmlFor={id("laborRole")}>
            Price from a labor rate
          </FieldLabel>
          <select
            id={id("laborRole")}
            name="laborRole"
            value={role}
            onChange={(e) => {
              const picked = LABOR_ROLES.find((r) => r === e.target.value);
              setRole(picked ?? "");
            }}
            className={selectClass}
          >
            {LABOR_ROLES.map((r) => {
              const rate = laborRates[r];
              return (
                <option key={r} value={r}>
                  {roleLabel(r)} ·{" "}
                  {rate === null
                    ? "no rate set"
                    : `${formatCents(rate)} / hour today`}
                </option>
              );
            })}
            <option value="">No — type a unit cost</option>
          </select>
          {pricedFromRate && (
            <span className="text-[13px] text-ink-muted">
              Priced per hour. Each estimate copies the rate in force on the day
              the line is added.
            </span>
          )}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field id={id("unit")} label="Unit">
          {pricedFromRate ? (
            <>
              <input type="hidden" name="unit" value="hour" />
              <Input
                id={id("unit")}
                value="hour"
                readOnly
                className="text-ink-muted"
              />
            </>
          ) : (
            <select
              id={id("unit")}
              name="unit"
              defaultValue={item?.unit ?? "each"}
              className={selectClass}
            >
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {UNIT_LABELS[u]}
                </option>
              ))}
            </select>
          )}
        </Field>
        {pricedFromRate ? (
          <input type="hidden" name="unitCost" value="0" />
        ) : (
          <Field id={id("unitCost")} label="Unit cost">
            <Input
              id={id("unitCost")}
              name="unitCost"
              inputMode="decimal"
              required
              defaultValue={
                item === null || item.laborRole !== null
                  ? ""
                  : dollars(item.unitCostCents)
              }
              placeholder="0.00"
            />
          </Field>
        )}
        <Field id={id("markup")} label="Markup %">
          <Input
            id={id("markup")}
            name="markup"
            inputMode="decimal"
            defaultValue={
              item?.markupBps === null || item?.markupBps === undefined
                ? ""
                : percent(item.markupBps)
            }
            placeholder={
              defaultMarkupBps === null
                ? "Default not set"
                : `Default ${percent(defaultMarkupBps)}%`
            }
          />
        </Field>
        <Field
          id={id("costCode")}
          label="Cost code"
          hint={
            codes.length === 0
              ? "Add a cost code first, under Cost codes."
              : undefined
          }
        >
          <select
            id={id("costCode")}
            name="costCodeId"
            required
            defaultValue={item?.costCodeId ?? ""}
            className={selectClass}
          >
            <option value="" disabled>
              Pick a cost code
            </option>
            {codes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} · {c.name}
                {c.archivedAt !== null ? " (archived)" : ""}
              </option>
            ))}
          </select>
        </Field>
        <Field id={id("trade")} label="Trade">
          <select
            id={id("trade")}
            name="trade"
            defaultValue={item?.trade ?? ""}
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
      <Field id={id("description")} label="Description (optional)">
        <Textarea
          id={id("description")}
          name="description"
          rows={2}
          defaultValue={item?.description ?? ""}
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
          Save item
        </Button>
      </div>
    </Form>
  );
}
