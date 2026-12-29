import { type KeyboardEvent, useRef } from "react";
import { TapButton } from "~/components/ui/tap-button";
import { LIMITS } from "~/lib/estimate-math";
import { formatWholeCents } from "~/lib/estimates";
import { cn } from "~/lib/utils";

type OptionTabsProps = {
  sectionName: string;
  /** Prefix for the tab and panel ids: tab `${idBase}-tab-${i}`, panel `${idBase}-panel`. */
  idBase: string;
  options: { name: string; priceCents: number | null }[];
  active: number;
  recommended: number;
  onSelect: (index: number) => void;
};

/** The id of the panel the tabs control (the option's lines). */
export const optionPanelId = (idBase: string) => `${idBase}-panel`;
export const optionTabId = (idBase: string, index: number) => `${idBase}-tab-${String(index)}`;

/**
 * Good / Better / Best for one section (locked mockups Main and BuilderDesktop): one tab per option with its price in
 * whole dollars; the recommended one carries a ★. On a phone the tabs fill the width with the price under the name; on
 * a desktop they sit in the section's title row as "Better ★ · $11,950". A section with one option is fixed scope and
 * shows no tabs. Keyboard: the tabs pattern (Left/Right, Home/End move and select; only the active tab is in the tab
 * order), controlling the option's lines panel.
 */
export function OptionTabs({ sectionName, idBase, options, active, recommended, onSelect }: OptionTabsProps) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  if (options.length < 2) return null;
  const shown = options.slice(0, LIMITS.optionsPerSectionMax);
  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = shown.length - 1;
    const next =
      event.key === "ArrowRight"
        ? index === last
          ? 0
          : index + 1
        : event.key === "ArrowLeft"
          ? index === 0
            ? last
            : index - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    onSelect(next);
    refs.current[next]?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label={`${sectionName} options`}
      className={cn("grid gap-1.5 lg:flex lg:flex-wrap", shown.length === 2 ? "grid-cols-2" : "grid-cols-3")}
    >
      {shown.map((option, index) => {
        const selected = index === active;
        const price = option.priceCents === null ? "—" : formatWholeCents(option.priceCents);
        return (
          <TapButton
            key={index}
            ref={(el) => {
              refs.current[index] = el;
            }}
            id={optionTabId(idBase, index)}
            role="tab"
            aria-selected={selected}
            aria-controls={optionPanelId(idBase)}
            tabIndex={selected ? 0 : -1}
            onClick={() => {
              onSelect(index);
            }}
            onKeyDown={(event) => {
              move(event, index);
            }}
            className={cn(
              "flex min-h-12 flex-col items-center justify-center gap-0.5 border px-2 text-[14px] lg:min-h-10 lg:flex-row lg:gap-1 lg:px-3.5 lg:text-[13px]",
              selected ? "border-accent bg-(--cc-raised) font-semibold text-ink" : "border-line text-ink-muted hover:text-ink",
            )}
          >
            <span className="max-w-full truncate">
              {option.name}
              {index === recommended && (
                <>
                  <span aria-hidden="true" className="ml-1 text-accent">
                    ★
                  </span>
                  <span className="sr-only">, recommended</span>
                </>
              )}
            </span>
            <span aria-hidden="true" className="hidden lg:inline">
              ·
            </span>
            <span className={cn("tabular font-hud text-[11px] lg:text-[13px]", selected && "text-accent lg:text-ink")}>{price}</span>
          </TapButton>
        );
      })}
    </div>
  );
}
