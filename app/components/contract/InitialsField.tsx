import { useId } from "react";
import { Input } from "~/components/ui/input";
import { cn } from "~/lib/utils";

/** Letters only, capitals, four at most: what sign_document takes. */
export function tidyInitials(value: string): string {
  return value.replace(/[^A-Za-z]/g, "").slice(0, 4).toUpperCase();
}

/** The box for a signer's initials on one marked section (locked mockups SignPhone, ContractDesktop). */
export function InitialsField({ section, value, onChange, disabled }: { section: string; value: string; onChange: (value: string) => void; disabled: boolean }) {
  const id = useId();
  return (
    <div className="flex items-center gap-2.5 lg:flex-col lg:items-start lg:gap-1">
      <label htmlFor={id} className="flex-1 text-[13px] text-ink lg:flex-none lg:text-xs lg:text-ink-muted">
        Your initials<span className="lg:sr-only"> for this section</span>
        <span className="sr-only">, {section}</span>
      </label>
      <Input
        id={id}
        value={value}
        disabled={disabled}
        autoComplete="off"
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        onChange={(e) => {
          onChange(tidyInitials(e.currentTarget.value));
        }}
        className={cn("tabular min-h-11 w-[84px] bg-(--cc-deep) px-2 text-center font-hud text-lg", value === "" ? "border-line-strong" : "border-accent")}
      />
    </div>
  );
}
