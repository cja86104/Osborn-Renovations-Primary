import type { ComponentProps } from "react";
import { cn } from "~/lib/utils";

export const fieldClass =
  "w-full rounded-md border border-line-strong in-data-[theme=daylight]:border-2 bg-surface px-3 text-base text-ink placeholder:text-ink-muted/70 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-danger";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(fieldClass, "h-11 in-data-[theme=daylight]:h-12", className)} {...props} />;
}
