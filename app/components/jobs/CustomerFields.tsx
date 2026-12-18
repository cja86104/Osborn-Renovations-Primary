import { useEffect, useState } from "react";
import { useFetcher } from "react-router";
import { Input } from "~/components/ui/input";
import { formatPhone } from "~/lib/leads";
import type { CustomerMatch } from "~/lib/leads.server";
import { cn } from "~/lib/utils";
import type { loader as matchLoader } from "~/routes/api.leads.match";

const LABEL = "hud text-[10px] text-ink-muted";
const CHOICE = "flex min-h-11 items-center gap-2 border px-3 text-[14px]";

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-[12px] text-ink-muted">
        {label}
      </label>
      {children}
    </div>
  );
}

/**
 * The Customer section of New job and of Add customer on the job panel (locked mockup NewJob, spec 2026-12-17 §5):
 * an existing customer found by name, phone or email (archived ones are not offered), or a new one. The form posts
 * customerMode, customerId, customerName, customerPhone, customerEmail and invite (jobCustomerSchema).
 */
export function CustomerFields({ idPrefix, showInvite = true }: { idPrefix: string; showInvite?: boolean }) {
  const [mode, setMode] = useState<"existing" | "new">("new");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<CustomerMatch | null>(null);
  const match = useFetcher<typeof matchLoader>();
  const load = match.load;
  useEffect(() => {
    if (mode !== "existing" || picked !== null || query.trim().length < 2) return;
    const timer = setTimeout(() => {
      const q = query.trim();
      void load(`/api/leads/match?${new URLSearchParams({ name: q, phone: q, email: q }).toString()}`);
    }, 300);
    return () => {
      clearTimeout(timer);
    };
  }, [mode, picked, query, load]);
  const results = mode === "existing" && picked === null && query.trim().length >= 2 ? (match.data?.customers ?? []) : [];
  const id = (name: string) => `${idPrefix}-${name}`;

  return (
    <fieldset className="panel-cut m-0 flex flex-col gap-3 border border-accent bg-surface p-4">
      <legend className={cn(LABEL, "px-1.5 text-accent")}>Customer · required</legend>
      <input type="hidden" name="customerMode" value={mode} />
      <input type="hidden" name="customerId" value={picked?.id ?? ""} />
      <div className="grid grid-cols-2 gap-1.5">
        {(["existing", "new"] as const).map((m) => (
          <label key={m} className={cn(CHOICE, mode === m ? "border-accent bg-(--cc-raised) font-semibold" : "border-line text-ink-muted")}>
            <input
              type="radio"
              name={`${idPrefix}-mode`}
              checked={mode === m}
              onChange={() => {
                setMode(m);
              }}
              className="accent-(--color-accent)"
            />
            {m === "existing" ? "Existing" : "New customer"}
          </label>
        ))}
      </div>

      {mode === "new" ? (
        <>
          <Field label="Name" htmlFor={id("name")}>
            <Input id={id("name")} name="customerName" autoComplete="off" maxLength={120} />
          </Field>
          <Field label="Email" htmlFor={id("email")}>
            <Input id={id("email")} name="customerEmail" type="email" autoComplete="off" maxLength={254} />
          </Field>
          <Field label="Phone" htmlFor={id("phone")}>
            <Input id={id("phone")} name="customerPhone" type="tel" inputMode="tel" autoComplete="off" maxLength={40} />
          </Field>
          <p className="m-0 text-[12px] text-ink-muted">A phone or an email is needed, or both.</p>
        </>
      ) : picked === null ? (
        <div className="flex flex-col gap-2">
          <label htmlFor={id("find")} className="sr-only">
            Find a customer
          </label>
          <Input
            id={id("find")}
            value={query}
            placeholder="Name, phone or email"
            autoComplete="off"
            onChange={(e) => {
              setQuery(e.target.value);
            }}
          />
          {results.length > 0 && (
            <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label="Customers on file">
              {results.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className="flex min-h-13 w-full flex-col justify-center border border-line px-3 py-1.5 text-left text-[14px] font-semibold text-ink hover:border-accent"
                    onClick={() => {
                      setPicked(c);
                    }}
                  >
                    {c.name}
                    <span className="text-[12px] font-normal text-ink-muted">
                      {[c.email, c.phone === null ? null : formatPhone(c.phone), c.properties[0]?.line ?? null].filter((v) => v !== null).join(" · ")}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="m-0 text-[12px] text-ink-muted">Archived customers aren&apos;t listed.</p>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3 border border-accent bg-(--cc-raised) px-3 py-2">
          <div className="flex flex-col">
            <span className="text-[15px] font-semibold">{picked.name}</span>
            <span className="text-[12px] text-ink-muted">{picked.email ?? (picked.phone === null ? "" : formatPhone(picked.phone))}</span>
          </div>
          <button
            type="button"
            className="min-h-11 px-2 text-[13px] text-accent"
            onClick={() => {
              setPicked(null);
            }}
          >
            Change
          </button>
        </div>
      )}

      {showInvite && (mode === "new" || picked?.email != null) && (
        <label className="flex min-h-11 items-start gap-2.5 border border-line-strong px-3 py-2 text-[14px]">
          <input type="checkbox" name="invite" defaultChecked className="mt-1 accent-(--color-accent)" />
          <span>
            Invite them to the portal
            <span className="block text-[12px] text-ink-muted">So they can sign in with an email link and follow the job.</span>
          </span>
        </label>
      )}
    </fieldset>
  );
}
