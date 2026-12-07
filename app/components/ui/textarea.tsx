import type { ComponentProps } from "react";
import { cn } from "~/lib/utils";
import { fieldClass } from "./input";

export function Textarea({ className, rows, ...props }: ComponentProps<"textarea">) {
  return <textarea rows={rows ?? 4} className={cn(fieldClass, "py-2.5 leading-relaxed", className)} {...props} />;
}
