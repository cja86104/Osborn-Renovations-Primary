import { useRef } from "react";
import { TapButton } from "~/components/ui/tap-button";
import { MAP_FILTERS, type MapFilter } from "~/lib/map/job-filter";
import { cn } from "~/lib/utils";

type MapFilterChipsProps = { value: MapFilter; counts: Record<MapFilter, number>; onChange: (filter: MapFilter) => void };

/** "Show jobs": All · Active · Upcoming · Warranty with counts, top left of the map (spec 2026-12-09 §5.1). */
export function MapFilterChips({ value, counts, onChange }: MapFilterChipsProps) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  // Arrow keys move the choice and the focus together, as in any radio group.
  const move = (from: number, step: number) => {
    const index = (from + step + MAP_FILTERS.length) % MAP_FILTERS.length;
    const next = MAP_FILTERS[index];
    if (next === undefined) return;
    onChange(next.key);
    buttons.current[index]?.focus();
  };
  return (
    <div role="radiogroup" aria-label="Show jobs" className="flex flex-wrap gap-1.5">
      {MAP_FILTERS.map((filter, index) => {
        const checked = filter.key === value;
        return (
          <TapButton
            key={filter.key}
            ref={(element) => {
              buttons.current[index] = element;
            }}
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            onClick={() => {
              onChange(filter.key);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                event.preventDefault();
                move(index, 1);
              } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                event.preventDefault();
                move(index, -1);
              }
            }}
            className={cn(
              "hud min-h-9 cursor-pointer border px-3 text-[11px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              checked ? "border-accent bg-accent/15 text-ink" : "border-line bg-(--cc-deep)/90 text-ink-muted",
            )}
          >
            {filter.label} <span className="tabular">{counts[filter.key]}</span>
          </TapButton>
        );
      })}
    </div>
  );
}
