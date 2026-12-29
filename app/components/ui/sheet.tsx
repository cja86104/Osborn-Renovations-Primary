import { cva, type VariantProps } from "class-variance-authority";
import { Dialog as SheetPrimitive } from "radix-ui";
import type { ComponentProps } from "react";
import { usePageRunning } from "~/lib/page-running";
import { cn } from "~/lib/utils";
import { IconClose } from "./icons";

export const Sheet = SheetPrimitive.Root;
export const SheetClose = SheetPrimitive.Close;
export const SheetTitle = SheetPrimitive.Title;
export const SheetDescription = SheetPrimitive.Description;

/** Off until the page runs in the browser, so an early tap is never lost. */
export function SheetTrigger({ disabled, className, ...props }: ComponentProps<typeof SheetPrimitive.Trigger>) {
  const running = usePageRunning();
  return <SheetPrimitive.Trigger {...props} disabled={disabled === true || !running} className={cn("disabled:opacity-50", className)} />;
}

const sheetVariants = cva("fixed z-50 flex flex-col gap-4 overflow-y-auto border-line bg-surface p-6 shadow-lg", {
  variants: {
    side: {
      right: "inset-y-0 right-0 h-dvh w-[min(26rem,100%)] border-l",
      left: "inset-y-0 left-0 h-dvh w-[min(22rem,100%)] border-r",
      bottom: "inset-x-0 bottom-0 max-h-[85dvh] rounded-t-lg border-t pb-[max(1.5rem,env(safe-area-inset-bottom))]",
    },
  },
  defaultVariants: { side: "right" },
});

export function SheetContent({
  className,
  side,
  children,
  ...props
}: ComponentProps<typeof SheetPrimitive.Content> & VariantProps<typeof sheetVariants>) {
  return (
    <SheetPrimitive.Portal>
      <SheetPrimitive.Overlay className="fixed inset-0 z-50 bg-ink/40" />
      <SheetPrimitive.Content className={cn(sheetVariants({ side }), className)} {...props}>
        {children}
        <SheetPrimitive.Close className="absolute right-3 top-3 inline-flex size-10 items-center justify-center rounded-md text-ink-muted hover:bg-paper-deep">
          <IconClose />
          <span className="sr-only">Close</span>
        </SheetPrimitive.Close>
      </SheetPrimitive.Content>
    </SheetPrimitive.Portal>
  );
}
