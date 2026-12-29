import { useEffect, useRef, useState } from "react";
import { Form, useFetcher } from "react-router";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { fieldClass, Input } from "~/components/ui/input";
import { formatPhone, LEAD_SOURCES, type LeadSource } from "~/lib/leads";
import type { CustomerMatch } from "~/lib/leads.server";
import { usePageRunning } from "~/lib/page-running";
import { cn } from "~/lib/utils";
import type { loader as matchLoader } from "~/routes/api.leads.match";

const LABEL = "hud text-[10px] text-ink-muted";
const FIRST_SOURCE: LeadSource = "referral";

function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      {htmlFor === undefined ? <span className={LABEL}>{label}</span> : <label htmlFor={htmlFor} className={LABEL}>{label}</label>}
      {children}
    </div>
  );
}

function matchUrl(params: Record<string, string>): string {
  return `/api/leads/match?${new URLSearchParams(params).toString()}`;
}

/**
 * New lead, phone first (locked mockup NewLead, spec §7.2). Typing a name, phone or email offers customers already
 * on file; an address already on file is offered as that house. Owner defaults to the person adding.
 */
export function NewLeadForm({
  owners,
  me,
  defaultDue,
  error,
  busy,
}: {
  owners: { id: string; name: string }[];
  me: string;
  defaultDue: string;
  error: string | null;
  busy: boolean;
}) {
  const form = useRef<HTMLFormElement>(null);
  const callerMatch = useFetcher<typeof matchLoader>();
  const addressMatch = useFetcher<typeof matchLoader>();
  const referrerMatch = useFetcher<typeof matchLoader>();
  const [customer, setCustomer] = useState<CustomerMatch | null>(null);
  const [propertyId, setPropertyId] = useState<string | null>(null);
  const [referrer, setReferrer] = useState<{ id: string; name: string } | null>(null);
  const [referrerText, setReferrerText] = useState("");
  const [source, setSource] = useState<LeadSource>(FIRST_SOURCE);
  const running = usePageRunning();
  // A source chosen before the page ran raised no change event: the browser holds the choice, read once the page runs.
  useEffect(() => {
    if (form.current === null) return;
    const chosen = new FormData(form.current).get("source");
    const known = LEAD_SOURCES.find((s) => s.value === chosen);
    if (known !== undefined) setSource(known.value);
  }, []);

  const read = (name: string) => {
    const value = form.current?.elements.namedItem(name);
    return value instanceof HTMLInputElement ? value.value : "";
  };
  const lookUpCaller = () => {
    if (customer !== null) return;
    void callerMatch.load(matchUrl({ name: read("name"), phone: read("phone"), email: read("email") }));
  };
  const lookUpAddress = () => {
    if (propertyId !== null) return;
    void addressMatch.load(matchUrl({ line1: read("address_line1"), city: read("city"), region: read("region"), postal: read("postal_code") }));
  };
  // Read straight from the lookup's answer, never copied into state by an effect: on the dev server an effect that
  // watches only the answer was sometimes skipped, and the house on file never showed (26 Dec 2026).
  const suggested = addressMatch.data?.property ?? null;
  const loadReferrers = referrerMatch.load;
  useEffect(() => {
    if (referrer !== null || referrerText.trim().length < 2) return;
    const timer = setTimeout(() => {
      void loadReferrers(matchUrl({ name: referrerText }));
    }, 300);
    return () => {
      clearTimeout(timer);
    };
  }, [referrerText, referrer, loadReferrers]);

  const callerSuggestions = customer === null ? (callerMatch.data?.customers ?? []) : [];
  const referrerSuggestions = referrer === null && referrerText.trim().length >= 2 ? (referrerMatch.data?.customers ?? []) : [];
  const ownProperties = customer?.properties ?? [];
  // A house on file picked with "Use it" (not one of the chosen customer's own): shown with Change (deep review).
  const usedHouse = propertyId !== null && suggested !== null && suggested.id === propertyId && !ownProperties.some((p) => p.id === propertyId) ? suggested : null;

  return (
    <Form ref={form} method="post" className="flex flex-col gap-3">
      <input type="hidden" name="customerId" value={customer?.id ?? ""} />
      <input type="hidden" name="propertyId" value={propertyId ?? ""} />
      <input type="hidden" name="referredBy" value={source === "referral" ? (referrer?.id ?? "") : ""} />

      {customer === null ? (
        <>
          <Field label="Name" htmlFor="name">
            <Input id="name" name="name" autoComplete="off" maxLength={120} required onBlur={lookUpCaller} />
          </Field>
          <Field label="Phone" htmlFor="phone">
            <Input id="phone" name="phone" type="tel" inputMode="tel" autoComplete="off" maxLength={40} onBlur={lookUpCaller} />
          </Field>
          <Field label="Email (optional)" htmlFor="email">
            <Input id="email" name="email" type="email" autoComplete="off" maxLength={254} onBlur={lookUpCaller} />
          </Field>
          {callerSuggestions.length > 0 && (
            <div className="border border-line-strong bg-(--cc-raised)" role="group" aria-label="Customers already on file">
              <p className={cn(LABEL, "m-0 px-3 pt-2")}>Already a customer?</p>
              <ul className="m-0 list-none p-0">
                {callerSuggestions.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      className="flex min-h-11 w-full items-center justify-between gap-3 px-3 text-left text-[15px] text-ink hover:bg-surface"
                      onClick={() => {
                        setCustomer(c);
                        setPropertyId(c.properties[0]?.id ?? null);
                      }}
                    >
                      <span>{c.name}</span>
                      <span className="text-[13px] text-ink-muted">{c.phone === null ? (c.email ?? "") : formatPhone(c.phone)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <div className="flex items-center justify-between gap-3 border border-line-strong px-3 py-2">
          <div className="flex flex-col">
            <span className={LABEL}>Customer</span>
            <span className="text-[16px] font-semibold">{customer.name}</span>
            <span className="text-[13px] text-ink-muted">{customer.phone === null ? (customer.email ?? "") : formatPhone(customer.phone)}</span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setCustomer(null);
              setPropertyId(null);
            }}
          >
            Change
          </Button>
        </div>
      )}

      <Field label="Job address">
        {ownProperties.length > 0 && (
          <div className="flex flex-col gap-1" role="radiogroup" aria-label="Which house">
            {ownProperties.map((p) => (
              <label key={p.id} className="flex min-h-11 items-center gap-2 border border-line-strong px-3 text-[15px]">
                <input
                  type="radio"
                  name="whichHouse"
                  checked={propertyId === p.id}
                  onChange={() => {
                    setPropertyId(p.id);
                  }}
                />
                {p.line}
              </label>
            ))}
            <label className="flex min-h-11 items-center gap-2 border border-line-strong px-3 text-[15px]">
              <input
                type="radio"
                name="whichHouse"
                checked={propertyId === null}
                onChange={() => {
                  setPropertyId(null);
                }}
              />
              A different address
            </label>
          </div>
        )}
        {usedHouse !== null && (
          <div className="flex items-center justify-between gap-3 border border-line-strong px-3 py-2">
            <div className="flex flex-col">
              <span className={LABEL}>House on file</span>
              <span className="text-[15px]">{usedHouse.line}</span>
              {usedHouse.customerName !== null && (
                <span className="text-[13px] text-ink-muted">{`On file for ${usedHouse.customerName}. A new customer gets their own copy.`}</span>
              )}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setPropertyId(null);
              }}
            >
              Change
            </Button>
          </div>
        )}
        {/* Kept on the page while a house is picked, so Change brings back what was typed. */}
        <div className="flex flex-col gap-2" hidden={propertyId !== null}>
          <Input aria-label="Street address" name="address_line1" autoComplete="off" maxLength={120} onBlur={lookUpAddress} />
          <Input aria-label="Unit or directions (optional)" placeholder="Unit or directions (optional)" name="address_line2" maxLength={120} />
          <div className="grid grid-cols-[minmax(0,1fr)_4.5rem_6rem] gap-2">
            <Input aria-label="Town" placeholder="Town" name="city" maxLength={120} onBlur={lookUpAddress} />
            <Input aria-label="State" placeholder="State" name="region" maxLength={120} defaultValue="PA" onBlur={lookUpAddress} />
            <Input aria-label="ZIP" placeholder="ZIP" name="postal_code" inputMode="numeric" maxLength={20} onBlur={lookUpAddress} />
          </div>
          {suggested !== null && (
            <div className="flex items-center justify-between gap-3 border border-line-strong bg-(--cc-raised) px-3 py-2 text-[14px]">
              <span>
                {suggested.customerName === null
                  ? "This house is already on file."
                  : `This house is on file for ${suggested.customerName}. A new customer gets their own copy.`}
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  setPropertyId(suggested.id);
                }}
              >
                Use it
              </Button>
            </div>
          )}
        </div>
      </Field>

      <Field label="What's the job" htmlFor="description">
        <Input id="description" name="description" maxLength={300} required />
      </Field>

      <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
        <legend className={cn(LABEL, "mb-1.5 p-0")}>How they heard</legend>
        <div className="flex flex-wrap gap-1.5">
          {LEAD_SOURCES.map((s) => (
            <label
              key={s.value}
              className={cn(
                "relative flex min-h-10 cursor-pointer items-center border px-2.5 text-[13px] has-focus-visible:outline-2 has-focus-visible:outline-accent",
                source === s.value ? "border-accent bg-accent font-semibold text-accent-ink" : "border-line-strong text-ink",
              )}
            >
              <input
                type="radio"
                name="source"
                value={s.value}
                defaultChecked={s.value === FIRST_SOURCE}
                onChange={() => {
                  setSource(s.value);
                }}
                className="absolute opacity-0"
              />
              {s.label}
            </label>
          ))}
        </div>
      </fieldset>

      {source === "referral" && (
        <Field label="Referred by" htmlFor="referrer">
          {referrer === null ? (
            <>
              <Input
                id="referrer"
                autoComplete="off"
                maxLength={120}
                disabled={!running}
                value={referrerText}
                onChange={(e) => {
                  setReferrerText(e.target.value);
                }}
              />
              {referrerSuggestions.length > 0 && (
                <ul className="m-0 list-none border border-t-0 border-line-strong bg-(--cc-raised) p-0">
                  {referrerSuggestions.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        className="flex min-h-11 w-full items-center px-3 text-left text-[15px] text-ink hover:bg-surface"
                        onClick={() => {
                          setReferrer({ id: c.id, name: c.name });
                        }}
                      >
                        {c.name}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {referrerText.trim().length >= 2 && referrerMatch.state === "idle" && referrerSuggestions.length === 0 && (
                <p className="m-0 text-[13px] text-ink-muted">No customer by that name yet. Add them as a lead first, or pick another source.</p>
              )}
            </>
          ) : (
            <div className="flex min-h-11 items-center justify-between border border-line-strong px-3 text-[15px]">
              <span>{referrer.name}</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setReferrer(null);
                }}
              >
                Change
              </Button>
            </div>
          )}
        </Field>
      )}
      {source === "other" && (
        <Field label="How they heard" htmlFor="sourceNote">
          <Input id="sourceNote" name="sourceNote" maxLength={120} required />
        </Field>
      )}

      <Field label="Next step" htmlFor="nextStep">
        <div className="flex gap-2">
          <Input id="nextStep" name="nextStep" defaultValue="Call back" maxLength={160} required className="min-w-0 flex-1" />
          <Input aria-label="Due" name="nextStepDue" type="datetime-local" defaultValue={defaultDue} required className="w-[13.5rem]" />
        </div>
      </Field>

      <Field label="Owner" htmlFor="ownerId">
        <select id="ownerId" name="ownerId" defaultValue={me} className={cn(fieldClass, "h-11")}>
          {owners.map((o) => (
            <option key={o.id} value={o.id}>
              {o.id === me ? `${o.name} (you)` : o.name}
            </option>
          ))}
        </select>
      </Field>

      {error !== null && <FormMessage tone="error">{error}</FormMessage>}
      <Button type="submit" variant="accent" size="lg" disabled={busy} className="panel-cut mt-1 min-h-13 text-[17px] font-semibold">
        {busy ? "Saving…" : "Save lead"}
      </Button>
      <p className="m-0 text-center text-[12px] text-ink-muted">Photos can be added from the lead.</p>
    </Form>
  );
}
