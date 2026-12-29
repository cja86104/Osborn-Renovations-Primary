import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import type { ComponentProps } from "react";
import { usePageRunning } from "~/lib/page-running";
import { cn } from "~/lib/utils";

export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "rounded-md bg-brand text-brand-ink hover:bg-brand/90",
        secondary: "rounded-md border border-line-strong bg-surface text-ink hover:bg-paper-deep",
        accent: "rounded-md bg-accent text-accent-ink hover:bg-accent/90",
        ghost: "rounded-md text-ink hover:bg-paper-deep",
        danger: "rounded-md bg-danger text-white hover:bg-danger/90",
        link: "text-brand underline-offset-4 hover:underline",
        pill: "rounded-full bg-brand text-brand-ink hover:bg-brand/90",
      },
      size: {
        sm: "h-9 px-3 text-sm in-data-[theme=daylight]:h-12",
        md: "h-11 px-4 text-[15px] in-data-[theme=daylight]:h-12",
        lg: "h-12 px-6 text-base",
        icon: "size-11",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export type ButtonProps = ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  };

/** One that posts a form works from the start; any other acts through the page's code, so it is off until that runs. */
export function Button({ className, variant, size, asChild = false, type = "button", disabled, ...props }: ButtonProps) {
  const running = usePageRunning();
  const off = disabled === true || (type === "button" && !running);
  if (asChild) {
    return <Slot.Root className={cn(buttonVariants({ variant, size }), className)} {...props} {...(disabled === undefined ? {} : { disabled })} />;
  }
  return <button type={type} disabled={off} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
