import type { ComponentProps } from "react";
import { usePageRunning } from "~/lib/page-running";
import { cn } from "~/lib/utils";

/** An unstyled button that acts through the page's code: off until the page runs, so an early tap is never lost. */
export function TapButton({ disabled, className, ...props }: Omit<ComponentProps<"button">, "type">) {
  const running = usePageRunning();
  return <button {...props} type="button" disabled={disabled === true || !running} className={cn("disabled:opacity-50", className)} />;
}
