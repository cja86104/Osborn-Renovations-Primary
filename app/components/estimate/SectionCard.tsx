import { useEffect, useState } from "react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { LIMITS, linePriceCents, optionTotals } from "~/lib/estimate-math";
import { blankLine, type DraftLine, type DraftSection, newClientKey, newOptionName } from "~/lib/estimates";
import { formatCents } from "~/lib/money";
import { cn } from "~/lib/utils";
import { type CodeChoice, LineRow, LineTableHead } from "./LineRow";
import { OptionTabs, optionPanelId, optionTabId } from "./OptionTabs";

/** The one option of a section with no choice (Good/Better/Best start once a second option is added). */
export const FIXED_SCOPE = "Standard";

/** A price the builder can show, or null while a line is past a limit (the save then names the problem). */
function safe<T>(read: () => T): T | null {
  try {
    return read();
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

/** What a folded section says after its name (locked mockup Main): its choice, a credit, or that it is an allowance. */
function foldedHint(section: DraftSection): string {
  if (section.options.length > 1) {
    const recommended = section.options[section.recommendedOptionIndex]?.name ?? "";
    return `· ${recommended} ★ of ${String(section.options.length)}`;
  }
  const lines = section.options[0]?.lines ?? [];
  if (lines.some((l) => l.kind === "credit")) return "· incl. credit";
  if (lines.length > 0 && lines.every((l) => l.kind === "allowance")) return "· allowance";
  return "";
}

type SectionCardProps = {
  section: DraftSection;
  /** The section's stable key (ids and the builder's open/editing sets). */
  sectionKey: string;
  open: boolean;
  /** False where every section stays open (a saved version's read-only view). */
  canFold?: boolean;
  readOnly: boolean;
  defaultMarkupBps: number | null;
  codes: CodeChoice[];
  codeLabel: (id: string | null) => string | null;
  /** "Crew lead rate" for a line whose library item is priced from a labor rate. */
  rateLabel: (line: DraftLine) => string | null;
  onExpand: () => void;
  onFold: () => void;
  onChange: (section: DraftSection) => void;
  onRemove: () => void;
  onOpenLibrary: (optionIndex: number) => void;
  /** Whether a line editor or the name field is open in this section (the builder holds Save until it closes). */
  onEditingChange: (sectionKey: string, editing: boolean) => void;
};

/**
 * One section of the estimate (locked mockups Main and BuilderDesktop). Folded, it is one row with its name, its
 * choice and its recommended price. Open, it shows the option tabs, the lines (a table on a desktop) and the add
 * buttons; the section's settings (options, recommended, name, remove) sit behind its ⋯ button.
 */
export function SectionCard({
  section,
  sectionKey,
  open,
  canFold = true,
  readOnly,
  defaultMarkupBps,
  codes,
  codeLabel,
  rateLabel,
  onExpand,
  onFold,
  onChange,
  onRemove,
  onOpenLibrary,
  onEditingChange,
}: SectionCardProps) {
  const [active, setActive] = useState(section.recommendedOptionIndex);
  const [renaming, setRenaming] = useState(section.name === "");
  const [settings, setSettings] = useState(false);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const editing = !readOnly && (editingKey !== null || renaming);
  useEffect(() => {
    onEditingChange(sectionKey, editing);
  }, [editing, sectionKey, onEditingChange]);

  const activeIndex = Math.min(active, section.options.length - 1);
  const option = section.options[activeIndex];
  const prices = section.options.map((o) => safe(() => optionTotals(o.lines).priceCents));
  const sectionPrice = prices[section.recommendedOptionIndex] ?? null;
  const optionFigures = option === undefined ? null : safe(() => optionTotals(option.lines));
  const idBase = `section-${sectionKey}`;
  const headingId = `${idBase}-title`;
  const name = section.name === "" ? "New section" : section.name;
  const target = section.options.length > 1 && option !== undefined ? `${name} · ${option.name}` : name;
  const priceText = sectionPrice === null ? "—" : formatCents(sectionPrice);

  if (!open) {
    return (
      <button
        type="button"
        onClick={onExpand}
        aria-expanded={false}
        aria-label={`Open ${name}`}
        className="panel-cut flex min-h-12 w-full items-center gap-3 border border-line bg-surface/90 px-3 text-left hover:border-line-strong lg:min-h-13"
      >
        <span className="min-w-0 flex-1 text-[15px] font-semibold [overflow-wrap:anywhere]">
          {name} <span className="text-[13px] font-normal text-ink-muted">{foldedHint(section)}</span>
        </span>
        <span className="tabular font-hud text-[14px]">{priceText}</span>
      </button>
    );
  }

  const setOption = (optionIndex: number, lines: DraftLine[]) => {
    onChange({ ...section, options: section.options.map((o, i) => (i === optionIndex ? { ...o, lines } : o)) });
  };
  const addLine = (kind: DraftLine["kind"]) => {
    if (option === undefined) return;
    const line = { ...blankLine(kind, defaultMarkupBps), clientKey: newClientKey() };
    setOption(activeIndex, [...option.lines, line]);
    setEditingKey(line.clientKey);
  };

  return (
    <section aria-labelledby={headingId} className="panel-cut border border-line-strong bg-surface/90">
      {/* Phone: name, price and buttons, then the tabs across. Desktop: name, tabs and buttons in one row. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-3 border-b border-line p-3 lg:gap-x-3.5">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {renaming && !readOnly ? (
            <div className="flex flex-1 flex-col gap-1">
              <h2 id={headingId} className="sr-only">
                {name}
              </h2>
              <label htmlFor={`${idBase}-name`} className="hud text-[11px] text-ink-muted">
                Section name
              </label>
              <Input
                id={`${idBase}-name`}
                defaultValue={section.name}
                autoFocus
                onBlur={(e) => {
                  const typed = e.target.value.trim();
                  if (typed !== "") {
                    onChange({ ...section, name: typed });
                    setRenaming(false);
                  }
                }}
              />
            </div>
          ) : (
            <h2 id={headingId} className="m-0 min-w-0 flex-1 font-heading text-xl font-semibold [overflow-wrap:anywhere]">
              {section.name}
            </h2>
          )}
          <span className="tabular font-hud text-[16px] font-semibold lg:hidden">{priceText}</span>
          {section.options.length === 1 && <span className="hud hidden text-[10px] text-ink-muted lg:inline">Fixed scope</span>}
        </div>
        {section.options.length > 1 && (
          <div className="order-last min-w-0 basis-full lg:order-none lg:basis-auto">
            <OptionTabs
              sectionName={name}
              idBase={idBase}
              options={section.options.map((o, i) => ({ name: o.name, priceCents: prices[i] ?? null }))}
              active={activeIndex}
              recommended={section.recommendedOptionIndex}
              onSelect={setActive}
            />
          </div>
        )}
        <div className="flex items-center gap-1.5">
          {!readOnly && (
            <button
              type="button"
              aria-label={`${name} settings`}
              aria-expanded={settings}
              aria-controls={`${idBase}-settings`}
              onClick={() => {
                setSettings((v) => !v);
              }}
              className={cn(
                "flex size-11 shrink-0 items-center justify-center border text-ink-muted hover:text-ink lg:size-10",
                settings ? "border-accent text-ink" : "border-line",
              )}
            >
              <span aria-hidden="true">⋯</span>
            </button>
          )}
          {canFold && (
          <button
            type="button"
            aria-label={`Fold ${name}`}
            onClick={onFold}
            disabled={editing}
            className="flex size-11 shrink-0 items-center justify-center border border-line text-ink-muted hover:text-ink disabled:opacity-40 lg:size-10"
          >
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path d="m6 15 6-6 6 6" />
            </svg>
          </button>
          )}
        </div>
      </div>

      {!readOnly && settings && (
        <div id={`${idBase}-settings`} className="flex flex-col gap-3 border-b border-line bg-(--cc-raised)/40 p-3">
          <div className="flex flex-wrap gap-2">
            {section.options.length > 1 && activeIndex !== section.recommendedOptionIndex && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  onChange({ ...section, recommendedOptionIndex: activeIndex });
                }}
              >
                Make {option?.name} recommended
              </Button>
            )}
            {section.options.length < LIMITS.optionsPerSectionMax && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                aria-label={`Add option to ${name}`}
                onClick={() => {
                  // The first option of a fixed-scope section becomes Good once there is a choice.
                  const named =
                    section.options.length === 1 && section.options[0]?.name === FIXED_SCOPE
                      ? [{ ...section.options[0], name: newOptionName(0) }]
                      : section.options;
                  // The copy's lines get keys of their own, so an open editor belongs to one option only.
                  const copy = {
                    name: newOptionName(named.length),
                    lines: (option?.lines ?? []).map((l) => ({ ...l, clientKey: newClientKey() })),
                  };
                  onChange({ ...section, options: [...named, copy] });
                  setActive(named.length);
                }}
              >
                Add option
              </Button>
            )}
            {section.options.length > 1 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Remove ${option?.name ?? ""} from ${name}`}
                onClick={() => {
                  const options = section.options.filter((_, i) => i !== activeIndex);
                  const recommended =
                    section.recommendedOptionIndex === activeIndex
                      ? 0
                      : section.recommendedOptionIndex > activeIndex
                        ? section.recommendedOptionIndex - 1
                        : section.recommendedOptionIndex;
                  onChange({ ...section, options, recommendedOptionIndex: recommended });
                  setActive(recommended);
                }}
              >
                Remove {option?.name}
              </Button>
            )}
            {!renaming && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Rename ${name}`}
                onClick={() => {
                  setRenaming(true);
                }}
              >
                Rename section
              </Button>
            )}
            <Button type="button" variant="ghost" size="sm" aria-label={`Remove section ${name}`} onClick={onRemove}>
              Remove section
            </Button>
          </div>
          {section.options.length > 1 && option !== undefined && (
            <div className="flex max-w-xs flex-col gap-1">
              <label htmlFor={`${idBase}-option-name`} className="hud text-[11px] text-ink-muted">
                Option name
              </label>
              <Input
                key={`${String(activeIndex)}-${option.name}`}
                id={`${idBase}-option-name`}
                defaultValue={option.name}
                onBlur={(e) => {
                  const typed = e.target.value.trim();
                  if (typed !== "" && typed !== option.name)
                    onChange({ ...section, options: section.options.map((o, i) => (i === activeIndex ? { ...o, name: typed } : o)) });
                }}
              />
            </div>
          )}
        </div>
      )}

      {option !== undefined && (
        <div
          id={optionPanelId(idBase)}
          {...(section.options.length > 1 ? { role: "tabpanel", "aria-labelledby": optionTabId(idBase, activeIndex) } : {})}
        >
          <ul className="m-0 list-none p-0" aria-label={section.options.length > 1 ? `${name} · ${option.name}` : `${name} lines`}>
            {option.lines.length > 0 && <LineTableHead />}
            {option.lines.length === 0 && <li className="px-3 py-3 text-[14px] text-ink-muted">No lines yet.</li>}
            {option.lines.map((line, lineIndex) => {
              const key = line.clientKey ?? `${String(activeIndex)}-${String(lineIndex)}`;
              return (
                <LineRow
                  key={key}
                  line={line}
                  priceCents={safe(() => linePriceCents(line))}
                  codeLabel={codeLabel(line.costCodeId)}
                  rateLabel={rateLabel(line)}
                  codes={codes}
                  readOnly={readOnly}
                  place={`line ${String(lineIndex + 1)} of ${target}`}
                  editing={editingKey === key}
                  onEdit={() => {
                    setEditingKey(key);
                  }}
                  onChange={(next) => {
                    setOption(
                      activeIndex,
                      option.lines.map((l, i) => (i === lineIndex ? next : l)),
                    );
                    setEditingKey(null);
                  }}
                  onCancelEdit={() => {
                    // A line just added and never finished goes again.
                    if (line.description === "") setOption(activeIndex, option.lines.filter((_, i) => i !== lineIndex));
                    setEditingKey(null);
                  }}
                  onRemove={() => {
                    setOption(
                      activeIndex,
                      option.lines.filter((_, i) => i !== lineIndex),
                    );
                    if (editingKey === key) setEditingKey(null);
                  }}
                />
              );
            })}
          </ul>
        </div>
      )}

      {(!readOnly || optionFigures !== null) && option !== undefined && (
        <div className="flex flex-wrap items-center gap-2 p-3">
          {!readOnly && (
            <>
              <Button
                type="button"
                variant="accent"
                className="panel-cut min-h-12 flex-[2] lg:min-h-10.5 lg:flex-none"
                aria-label={`Add from library to ${target}`}
                onClick={() => {
                  onOpenLibrary(activeIndex);
                }}
              >
                Add from library
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="min-h-12 flex-1 lg:min-h-10.5 lg:flex-none"
                aria-label={`Add line to ${target}`}
                onClick={() => {
                  addLine("item");
                }}
              >
                Add line
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Add allowance to ${target}`}
                onClick={() => {
                  addLine("allowance");
                }}
              >
                Add allowance
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Add credit to ${target}`}
                onClick={() => {
                  addLine("credit");
                }}
              >
                Add credit
              </Button>
            </>
          )}
          {optionFigures !== null && (
            <span className="tabular ml-auto hidden font-hud text-[13px] text-ink-muted lg:inline">
              {section.options.length > 1 ? `${option.name}: cost ` : "Cost "}
              {formatCents(optionFigures.costCents)} · price {formatCents(optionFigures.priceCents)}
            </span>
          )}
        </div>
      )}
    </section>
  );
}
