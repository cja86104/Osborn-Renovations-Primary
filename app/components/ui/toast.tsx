import { Toaster as SonnerToaster } from "sonner";

export { toast } from "sonner";

export function Toaster() {
  return (
    <SonnerToaster
      position="top-center"
      toastOptions={{
        classNames: {
          toast: "!rounded-md !border !border-line !bg-surface !text-ink !shadow-lg !font-sans",
          description: "!text-ink-muted",
          error: "!border-danger/40",
          success: "!border-success/40",
        },
      }}
    />
  );
}
