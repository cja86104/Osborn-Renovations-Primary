import { useState } from "react";
import { Button, type ButtonProps } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { cn } from "~/lib/utils";

/** Copy link: an address on the clipboard, for John to text himself; shown to select by hand where the clipboard is refused. */
export function CopyLink({
  url,
  label,
  text = "Copy link",
  accessibleName,
  variant,
  className,
  buttonClassName,
}: {
  url: string;
  /** Names the address when it has to be copied by hand. */
  label: string;
  /** What the button says. */
  text?: string;
  /** The button's name for a screen reader, where several are on one page ("Copy Dana Miller's link"). */
  accessibleName?: string;
  variant: ButtonProps["variant"];
  className?: string;
  buttonClassName?: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "manual">("idle");
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Button
        type="button"
        variant={variant}
        className={cn("w-full gap-2", buttonClassName)}
        aria-label={state === "copied" ? undefined : accessibleName}
        onClick={() => {
          navigator.clipboard.writeText(url).then(
            () => {
              setState("copied");
            },
            () => {
              setState("manual");
            },
          );
        }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="8" y="8" width="12" height="12" />
          <path d="M4 16V4h12" />
        </svg>
        {state === "copied" ? "Link copied" : text}
      </Button>
      {state === "manual" && (
        <Input
          aria-label={label}
          readOnly
          value={url}
          onFocus={(e) => {
            e.currentTarget.select();
          }}
          className="text-[13px]"
        />
      )}
    </div>
  );
}
