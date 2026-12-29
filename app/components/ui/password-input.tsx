import { type ComponentProps, useState } from "react";
import { LineIcon } from "~/components/shell/LineIcons";
import { Input } from "~/components/ui/input";
import { TapButton } from "~/components/ui/tap-button";
import { cn } from "~/lib/utils";

/**
 * A password field with a show/hide button (9 Dec 2026: the most asked-for change). The button never submits the
 * form; the field keeps what was typed when it switches between hidden and shown.
 */
export function PasswordInput({ className, id, ...props }: Omit<ComponentProps<"input">, "type">) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <Input id={id} type={shown ? "text" : "password"} className={cn("pr-12", className)} {...props} />
      <TapButton
        aria-controls={id}
        aria-pressed={shown}
        aria-label={shown ? "Hide password" : "Show password"}
        onClick={() => {
          setShown((value) => !value);
        }}
        className="absolute inset-y-0 right-0 inline-flex w-12 items-center justify-center rounded-r-md text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
      >
        <LineIcon icon={shown ? "eye-off" : "eye"} className="size-5" />
      </TapButton>
    </div>
  );
}
