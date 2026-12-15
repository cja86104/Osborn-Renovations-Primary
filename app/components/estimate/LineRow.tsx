import { useState } from "react";
import { KIND_LABELS } from "~/components/library/ItemForm";
import { selectClass } from "~/components/library/LibraryParts";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { TONE_CLASSES } from "~/components/command/StatusBadge";
import { Input } from "~/components/ui/input";
import {
  cleanText,
  parseDollarsToCents,
  parseMarkupToBps,
  parseQuantityToMilli,
} from "~/lib/cost-library";
import { ITEM_KINDS, type ItemKind, LIMITS, UNIT_LABELS, UNITS, type Unit } from "~/lib/estimate-math";
import { type DraftLine, percentText, quantityText } from "~/lib/estimates";
import { charCount } from "~/lib/jobs";
import { formatCents } from "~/lib/money";
import { cn } from "~/lib/utils";

export type CodeChoice = { id: string; label: string };

const TAG = "hud inline-flex items-center border px-1.5 text-[10px]";

/**
 * The desktop line table's columns (locked mockup BuilderDesktop): Line · Code · Qty · Unit · Unit cost · Markup ·
 * Price, then Edit and Remove. Shared by the header row (LineTableHead) and every LineRow.
 */
export const LINE_GRID =
  "lg:grid lg:grid-cols-[minmax(0,1fr)_5rem_3.5rem_5rem_6rem_4rem_6.5rem_8.5rem] lg:items-center lg:gap-3";

/** The desktop table's column titles (hidden on phones, where each line reads as one sentence). */
export function LineTableHead() {
  return (
    <li aria-hidden="true" className={cn("hidden border-b border-line px-3 py-2 text-[11px] text-ink-muted", LINE_GRID)}>
      <span className="hud">Line</span>
      <span className="hud">Code</span>
      <span className="hud text-right">Qty</span>
      <span className="hud">Unit</span>
      <span className="hud text-right">Unit cost</span>
      <span className="hud text-right">Markup</span>
      <span className="hud text-right">Price</span>
      <span />
    </li>
  );
}

/** What one line costs the homeowner, shown on the row: "32 linear ft × $245.00 · 25% · Crew lead rate". */
function lineMath(line: DraftLine, rateLabel: string | null): string {
  if (line.kind === "credit") return "Credit · lump sum";
  if (line.kind === "allowance")
    return line.markupBps === 0 ? "Allowance · lump sum" : `Allowance · ${percentText(line.markupBps)}`;
  const math = `${quantityText(line.qtyMilli)} ${UNIT_LABELS[line.unit]} × ${formatCents(line.unitCostCents)} · ${percentText(line.markupBps)}`;
  return rateLabel === null ? math : `${math} · ${rateLabel}`;
}

type LineRowProps = {
  line: DraftLine;
  /** The line's price, or null while it is past a limit. */
  priceCents: number | null;
  codeLabel: string | null;
  /** "Crew lead rate" when the line came from a library item priced from a labor rate. */
  rateLabel: string | null;
  codes: CodeChoice[];
  readOnly: boolean;
  /** A label for the row's buttons: "line 2 of Cabinets · Better". */
  place: string;
  /** Editing is held by the section, so the builder knows when a line is open (nothing is saved half-typed). */
  editing: boolean;
  onEdit: () => void;
  onChange: (line: DraftLine) => void;
  onCancelEdit: () => void;
  onRemove: () => void;
};

/**
 * One line of an option (locked mockups Main and BuilderDesktop). On a phone: what it is, its math and its price; on a
 * desktop a table row with the same figures in columns. Edit opens the line in place; typed money, quantities and
 * percents are read with the cost library's parsers and the line only changes when every field reads.
 */
export function LineRow({
  line,
  priceCents,
  codeLabel,
  rateLabel,
  codes,
  readOnly,
  place,
  editing,
  onEdit,
  onChange,
  onCancelEdit,
  onRemove,
}: LineRowProps) {
  if (editing && !readOnly) {
    return (
      <li className="border-b border-line px-3 py-3">
        <LineEditor line={line} codes={codes} place={place} onDone={onChange} onCancel={onCancelEdit} />
      </li>
    );
  }
  const lump = line.kind !== "item";
  const price = priceCents === null ? "—" : formatCents(priceCents);
  const priceClass = cn("tabular font-hud text-[14px]", line.kind === "credit" && "text-[#A9D69A]");
  const tags = (
    <>
      {line.kind === "allowance" && (
        <span className={cn(TAG, "border-line-strong text-accent")}>
          <span className="lg:hidden">Allowance · homeowner picks</span>
          <span className="hidden lg:inline">Allowance</span>
        </span>
      )}
      {line.kind === "credit" && <span className={cn(TAG, TONE_CLASSES.finishing.badge)}>Credit</span>}
      {line.specialOrder && <span className={cn(TAG, "border-line-strong text-accent")}>Special order</span>}
      {line.archivedSource && <span className={cn(TAG, "border-danger text-danger")}>Item changed · check the price</span>}
    </>
  );
  return (
    <li className={cn("flex flex-col gap-1.5 border-b border-line px-3 py-2.5", LINE_GRID)}>
      {/* Phone: one sentence and the price. */}
      <div className="flex min-w-0 items-start gap-3 lg:hidden">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[15px] font-semibold [overflow-wrap:anywhere]">{line.description}</span>
          <span className="tabular font-hud text-[12px] text-ink-muted">
            {lineMath(line, rateLabel)}
            {codeLabel !== null && ` · ${codeLabel}`}
          </span>
          <span className="flex flex-wrap gap-1.5">{tags}</span>
        </div>
        <span className={cn(priceClass, "shrink-0")}>{price}</span>
      </div>
      {/* Desktop: the table's columns. */}
      <div className="hidden min-w-0 flex-wrap items-center gap-x-2 gap-y-1 lg:flex">
        <span className="text-[15px] [overflow-wrap:anywhere]">{line.description}</span>
        {rateLabel !== null && line.kind === "item" && <span className="text-[12px] text-ink-muted">· {rateLabel}</span>}
        {tags}
      </div>
      <span className="tabular hidden font-hud text-[13px] text-ink-muted lg:block">
        <span className="sr-only">Code </span>
        {codeLabel ?? ""}
      </span>
      <span className="tabular hidden text-right font-hud text-[14px] lg:block">
        <span className="sr-only">Quantity </span>
        {quantityText(line.qtyMilli)}
      </span>
      <span className="hidden text-[14px] lg:block">{UNIT_LABELS[lump ? "lump_sum" : line.unit]}</span>
      <span className="tabular hidden text-right font-hud text-[14px] lg:block">
        <span className="sr-only">Unit cost </span>
        {line.kind === "credit" ? "" : formatCents(line.unitCostCents)}
      </span>
      <span className="tabular hidden text-right font-hud text-[14px] lg:block">
        <span className="sr-only">Markup </span>
        {line.kind === "credit" ? "—" : percentText(line.markupBps)}
      </span>
      <span className={cn(priceClass, "hidden text-right lg:block")}>
        <span className="sr-only">Price </span>
        {price}
      </span>
      {!readOnly ? (
        <div className="flex gap-2 lg:justify-end">
          <Button type="button" variant="secondary" size="sm" aria-label={`Edit ${place}`} onClick={onEdit}>
            Edit
          </Button>
          <Button type="button" variant="ghost" size="sm" aria-label={`Remove ${place}`} onClick={onRemove}>
            Remove
          </Button>
        </div>
      ) : (
        <span className="hidden lg:block" />
      )}
    </li>
  );
}

type LineEditorProps = {
  line: DraftLine;
  codes: CodeChoice[];
  place: string;
  onDone: (line: DraftLine) => void;
  onCancel: () => void;
};

const dollarsText = (cents: number) => (cents / 100).toFixed(2);

function LineEditor({ line, codes, place, onDone, onCancel }: LineEditorProps) {
  const lump = line.kind !== "item";
  const [description, setDescription] = useState(line.description);
  const [quantity, setQuantity] = useState(quantityText(line.qtyMilli));
  const [unit, setUnit] = useState<Unit>(line.unit);
  const [cost, setCost] = useState(
    line.unitCostCents === 0 && line.description === ""
      ? ""
      : dollarsText(line.unitCostCents),
  );
  const [markup, setMarkup] = useState(
    percentText(line.markupBps).replace("%", ""),
  );
  const [codeId, setCodeId] = useState(line.costCodeId ?? "");
  const [itemKind, setItemKind] = useState<ItemKind>(line.itemKind ?? "material");
  const [specialOrder, setSpecialOrder] = useState(line.specialOrder);
  const [specialNote, setSpecialNote] = useState(line.specialOrderNote ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const id = (name: string) =>
    `line-${place.replace(/[^a-z0-9]+/gi, "-")}-${name}`;

  /** The line as typed, or the first thing that doesn't read. */
  const read = (): DraftLine | string => {
    const text = cleanText(description);
    if (text === null) return "Describe the line.";
    if (charCount(text) > LIMITS.descriptionMax)
      return `Use ${String(LIMITS.descriptionMax)} characters or fewer.`;
    const qtyMilli = lump ? 1000 : parseQuantityToMilli(quantity);
    if (qtyMilli === null) return "Enter a quantity, like 12.5.";
    const unitCostCents = parseDollarsToCents(cost);
    if (unitCostCents === null)
      return lump
        ? "Enter the amount, like 2,400.00."
        : "Enter the cost per unit, like 12.50.";
    const markupBps =
      line.kind === "credit" || markup.trim() === ""
        ? 0
        : parseMarkupToBps(markup);
    if (markupBps === null)
      return "Use a percent with up to 2 decimals, like 12.25.";
    const note = cleanText(specialNote);
    if (
      specialOrder &&
      note !== null &&
      charCount(note) > LIMITS.descriptionMax
    )
      return "Keep the special-order note short.";
    return {
      ...line,
      description: text,
      qtyMilli,
      unit: lump ? "lump_sum" : unit,
      unitCostCents,
      markupBps,
      itemKind: line.kind === "item" ? itemKind : null,
      costCodeId: codeId === "" ? null : codeId,
      specialOrder: line.kind === "item" && specialOrder,
      specialOrderNote: line.kind === "item" && specialOrder ? note : null,
    };
  };
  const done = () => {
    const next = read();
    if (typeof next === "string") setProblem(next);
    else onDone(next);
  };

  return (
    <div
      className="flex flex-col gap-3"
      role="group"
      aria-label={`Edit ${place}`}
    >
      <div className="flex flex-col gap-1">
        <label
          htmlFor={id("description")}
          className="hud text-[11px] text-ink-muted"
        >
          {line.kind === "credit" ? "What the credit is for" : "Description"}
        </label>
        <Input
          id={id("description")}
          value={description}
          autoFocus
          onChange={(e) => {
            setDescription(e.target.value);
          }}
        />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {!lump && (
          <>
            <div className="flex flex-col gap-1">
              <label
                htmlFor={id("qty")}
                className="hud text-[11px] text-ink-muted"
              >
                Quantity
              </label>
              <Input
                id={id("qty")}
                inputMode="decimal"
                value={quantity}
                onChange={(e) => {
                  setQuantity(e.target.value);
                }}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label
                htmlFor={id("unit")}
                className="hud text-[11px] text-ink-muted"
              >
                Unit
              </label>
              <select
                id={id("unit")}
                value={unit}
                onChange={(e) => {
                  const picked = UNITS.find((u) => u === e.target.value);
                  if (picked !== undefined) setUnit(picked);
                }}
                className={selectClass}
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {UNIT_LABELS[u]}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
        <div className="flex flex-col gap-1">
          <label
            htmlFor={id("cost")}
            className="hud text-[11px] text-ink-muted"
          >
            {lump ? "Amount" : "Unit cost"}
          </label>
          <Input
            id={id("cost")}
            inputMode="decimal"
            placeholder="0.00"
            value={cost}
            onChange={(e) => {
              setCost(e.target.value);
            }}
          />
        </div>
        {line.kind !== "credit" && (
          <div className="flex flex-col gap-1">
            <label
              htmlFor={id("markup")}
              className="hud text-[11px] text-ink-muted"
            >
              Markup %
            </label>
            <Input
              id={id("markup")}
              inputMode="decimal"
              value={markup}
              onChange={(e) => {
                setMarkup(e.target.value);
              }}
            />
          </div>
        )}
      </div>
      {line.kind === "item" && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="flex flex-col gap-1">
            <label htmlFor={id("kind")} className="hud text-[11px] text-ink-muted">
              Kind
            </label>
            <select
              id={id("kind")}
              value={itemKind}
              onChange={(e) => {
                const picked = ITEM_KINDS.find((k) => k === e.target.value);
                if (picked !== undefined) setItemKind(picked);
              }}
              className={selectClass}
            >
              {ITEM_KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label
              htmlFor={id("code")}
              className="hud text-[11px] text-ink-muted"
            >
              Cost code (optional)
            </label>
            <select
              id={id("code")}
              value={codeId}
              onChange={(e) => {
                setCodeId(e.target.value);
              }}
              className={selectClass}
            >
              <option value="">No cost code</option>
              {codes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label className="flex min-h-11 items-center gap-2 text-[15px]">
              <input
                type="checkbox"
                checked={specialOrder}
                onChange={(e) => {
                  setSpecialOrder(e.target.checked);
                }}
                className="size-5 accent-(--color-accent)"
              />
              Special order
            </label>
            {specialOrder && (
              <>
                <label htmlFor={id("note")} className="sr-only">
                  Special-order note
                </label>
                <Input
                  id={id("note")}
                  placeholder="Lead time, supplier…"
                  value={specialNote}
                  onChange={(e) => {
                    setSpecialNote(e.target.value);
                  }}
                />
              </>
            )}
          </div>
        </div>
      )}
      {problem !== null && <FormMessage tone="error">{problem}</FormMessage>}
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
          type="button"
          variant="accent"
          className="flex-[2]"
          onClick={done}
        >
          Done
        </Button>
      </div>
    </div>
  );
}
