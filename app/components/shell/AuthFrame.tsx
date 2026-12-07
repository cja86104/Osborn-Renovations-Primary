import type { ReactNode } from "react";

/** Calm, centred frame for sign-in and invitation pages: company name in the display serif, one panel. */
export function AuthFrame({ companyName, children }: { companyName: string | null; children: ReactNode }) {
  return (
    <main className="min-h-dvh bg-paper px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(3rem,env(safe-area-inset-top))]">
      <div className="mx-auto flex w-full max-w-md flex-col gap-8">
        {companyName !== null && (
          <p className="text-center font-display text-3xl leading-tight text-brand">{companyName}</p>
        )}
        <div className="rounded-lg border border-line bg-surface p-6 shadow-sm sm:p-8">{children}</div>
      </div>
    </main>
  );
}

export function FormMessage({ tone, children }: { tone: "error" | "info"; children: ReactNode }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={
        tone === "error"
          ? "rounded-md border border-danger/30 bg-danger/8 px-3 py-2 text-[15px] text-danger"
          : "rounded-md border border-line bg-paper px-3 py-2 text-[15px] text-ink"
      }
    >
      {children}
    </p>
  );
}
