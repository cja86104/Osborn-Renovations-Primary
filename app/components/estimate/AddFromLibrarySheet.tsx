import { useEffect, useMemo, useState } from "react";
import { useFetcher } from "react-router";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "~/components/ui/sheet";
import { parseQuantityToMilli } from "~/lib/cost-library";
import { UNIT_LABELS, type Unit } from "~/lib/estimate-math";
import type { DraftLine } from "~/lib/estimates";
import { formatCents } from "~/lib/money";
import { cn } from "~/lib/utils";

export type LibraryChoice =
  | {
      type: "assembly";
      id: string;
      name: string;
      unit: Unit;
      itemCount: number;
      trade: string | null;
    }
  | {
      type: "item";
      id: string;
      name: string;
      unit: Unit;
      kindLabel: string;
      price: string;
      code: string | null;
      trade: string | null;
    };

type Filter = "all" | "assembly" | "item";

type AddFromLibrarySheetProps = {
  open: boolean;
  /** "Cabinets · Better": where the lines go. */
  target: string;
  choices: LibraryChoice[];
  onClose: () => void;
  onAdd: (lines: DraftLine[]) => void;
};

/**
 * Add from library (locked mockup AddFromLibrary): search items and assemblies, pick one, type a quantity and add.
 * The server copies today's library prices into the lines (Postgres library_lines); the builder appends them to the
 * option and they are saved with the draft. Changing the library later never changes them.
 */
export function AddFromLibrarySheet({
  open,
  target,
  choices,
  onClose,
  onAdd,
}: AddFromLibrarySheetProps) {
  const fetcher = useFetcher<{ lines?: DraftLine[]; error?: string }>();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [picked, setPicked] = useState<string | null>(null);
  const [quantity, setQuantity] = useState("1");
  const [problem, setProblem] = useState<string | null>(null);
  const [handled, setHandled] = useState<unknown>(null);

  const shown = useMemo(() => {
    const words = query.trim().toLowerCase();
    return choices.filter(
      (c) =>
        (filter === "all" || c.type === filter) &&
        (words === "" ||
          c.name.toLowerCase().includes(words) ||
          (c.type === "item" && (c.code ?? "").toLowerCase().includes(words))),
    );
  }, [choices, filter, query]);
  const choice = choices.find((c) => `${c.type}:${c.id}` === picked) ?? null;

  // Lines the server copied go into the option once, then the sheet closes.
  useEffect(() => {
    const result = fetcher.data;
    if (fetcher.state !== "idle" || result === undefined || result === handled)
      return;
    setHandled(result);
    if (result.lines !== undefined) {
      onAdd(result.lines);
      setPicked(null);
      setQuantity("1");
      onClose();
    }
  }, [fetcher.state, fetcher.data, handled, onAdd, onClose]);

  const add = () => {
    if (choice === null) return;
    const qtyMilli = parseQuantityToMilli(quantity);
    if (qtyMilli === null || qtyMilli === 0) {
      setProblem("Enter a quantity above zero, like 12.5.");
      return;
    }
    setProblem(null);
    const form = new FormData();
    form.set("intent", "add-lines");
    form.set(choice.type === "assembly" ? "assemblyId" : "itemId", choice.id);
    form.set("qtyMilli", String(qtyMilli));
    void fetcher.submit(form, { method: "post" });
  };
  const serverError =
    fetcher.state === "idle" &&
    fetcher.data?.error !== undefined &&
    fetcher.data === handled
      ? fetcher.data.error
      : null;

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="bottom"
        data-theme="command"
        className="bg-(--cc-deep) text-ink sm:inset-x-auto sm:right-6 sm:w-[30rem]"
      >
        <div className="flex flex-col gap-0.5">
          <span className="hud text-[11px] text-ink-muted">
            Adding to {target}
          </span>
          <SheetTitle className="m-0 font-heading text-2xl font-semibold">
            Add from library
          </SheetTitle>
        </div>
        <SheetDescription className="sr-only">
          Search your items and assemblies and add one with a quantity.
        </SheetDescription>
        <div className="flex flex-col gap-2">
          <label
            htmlFor="library-sheet-search"
            className="hud text-[11px] text-ink-muted"
          >
            Search items and assemblies
          </label>
          <Input
            id="library-sheet-search"
            type="search"
            value={query}
            autoComplete="off"
            onChange={(e) => {
              setQuery(e.target.value);
            }}
          />
          <div className="flex gap-1.5" role="group" aria-label="Show">
            {(
              [
                ["all", "All"],
                ["assembly", "Assemblies"],
                ["item", "Items"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={filter === key}
                onClick={() => {
                  setFilter(key);
                }}
                className={cn(
                  "min-h-10 border px-3 text-[14px]",
                  filter === key
                    ? "border-accent bg-accent/15 text-ink"
                    : "border-line text-ink-muted",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <ul
          className="m-0 max-h-[40dvh] list-none overflow-y-auto border-t border-line p-0"
          aria-label="Library"
        >
          {shown.length === 0 && (
            <li className="px-3 py-3 text-[14px] text-ink-muted">
              {choices.length === 0
                ? "The cost library is empty. Add items in Cost library first."
                : "Nothing matches."}
            </li>
          )}
          {shown.map((c) => {
            const key = `${c.type}:${c.id}`;
            const selected = key === picked;
            return (
              <li
                key={key}
                className={cn(
                  "border-b border-line",
                  selected && "bg-(--cc-raised)",
                )}
              >
                <button
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setPicked(key);
                    setProblem(null);
                  }}
                  className="flex min-h-14 w-full flex-col items-start gap-0.5 px-3 py-2 text-left"
                >
                  <span className="text-[15px] font-semibold">{c.name}</span>
                  <span className="text-[12px] text-ink-muted">
                    {c.type === "assembly"
                      ? `Assembly · per ${UNIT_LABELS[c.unit]} · ${c.itemCount === 1 ? "1 item" : `${String(c.itemCount)} items`}${c.trade === null ? "" : ` · ${c.trade}`}`
                      : `${c.kindLabel} · ${c.price} / ${UNIT_LABELS[c.unit]}${c.code === null ? "" : ` · ${c.code}`}`}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {choice !== null && (
          <div className="flex items-end gap-3">
            <div className="flex w-32 flex-col gap-1">
              <label
                htmlFor="library-sheet-qty"
                className="hud text-[11px] text-ink-muted"
              >
                Quantity
              </label>
              <Input
                id="library-sheet-qty"
                inputMode="decimal"
                value={quantity}
                onChange={(e) => {
                  setQuantity(e.target.value);
                }}
              />
            </div>
            <span className="pb-3 text-[14px] text-ink-muted">
              {UNIT_LABELS[choice.unit]}
            </span>
            {choice.type === "assembly" && (
              <span className="tabular ml-auto pb-3 font-hud text-[13px] text-ink-muted">
                Adds{" "}
                {choice.itemCount === 1
                  ? "1 line"
                  : `${String(choice.itemCount)} lines`}
              </span>
            )}
          </div>
        )}
        {(problem ?? serverError) !== null && (
          <FormMessage tone="error">{problem ?? serverError}</FormMessage>
        )}
        <p className="m-0 text-[12px] text-ink-muted">
          Today's library prices are copied in. Changing the library later won't
          change this estimate.
        </p>
        <Button
          type="button"
          variant="accent"
          className="panel-cut min-h-12"
          disabled={choice === null || fetcher.state !== "idle"}
          onClick={add}
        >
          {choice === null
            ? "Pick an item or assembly"
            : choice.type === "assembly"
              ? `Add ${choice.itemCount === 1 ? "1 line" : `${String(choice.itemCount)} lines`}`
              : "Add line"}
        </Button>
      </SheetContent>
    </Sheet>
  );
}

/** "$245.00" for the sheet's item rows; labor priced from a rate says so instead. */
export function itemPriceText(
  unitCostCents: number,
  rateRole: string | null,
): string {
  return rateRole === null ? formatCents(unitCostCents) : `${rateRole} rate`;
}
