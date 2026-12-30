import { useEffect, useRef, useState, type ReactNode } from "react";
import { Form, useFetcher } from "react-router";
import { CustomerFields } from "~/components/jobs/CustomerFields";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import { roleLabel } from "~/lib/auth/roles";
import { geocodeLine, normalizeLine } from "~/lib/job-site";
import { charCount, WORK_DETAILS_MAX } from "~/lib/jobs";
import { firstNames } from "~/lib/quick-jobs";
import { cn } from "~/lib/utils";
import type { action as geocodeAction } from "~/routes/api.geocode";

export type QuickJobField = "name" | "workDetails" | "customer" | "address" | "going" | "when" | "total";
export type CrewMember = { id: string; name: string; role: "crew_lead" | "crew" };

const HINT = "m-0 text-[13px] leading-snug text-ink-muted";
const BOX = "h-auto min-h-[46px] rounded-none bg-paper";

/**
 * New quick job (Phase 5B; locked mockup NewQuickJob): what's wrong, who for, where, who goes, when and maybe how much,
 * on one phone screen. Nothing typed is lost when something is refused: the browser keeps every box.
 */
export function QuickJobForm({ crew, today, busy, error }: { crew: CrewMember[]; /** The company's date. */ today: string; busy: boolean; error: { message: string; field: QuickJobField | null } | null }) {
  const form = useRef<HTMLFormElement>(null);
  const [going, setGoing] = useState<string[]>([]);
  const [details, setDetails] = useState(0);
  const readGoing = () => {
    if (form.current !== null) setGoing(new FormData(form.current).getAll("going").filter((v) => typeof v === "string"));
  };
  // Anyone ticked before the page ran in the browser.
  useEffect(readGoing, []);
  const names = firstNames(crew.filter((c) => going.includes(c.id)).map((c) => c.name));
  const about = (field: QuickJobField) => (error?.field === field ? <FormMessage tone="error">{error.message}</FormMessage> : null);

  return (
    <Form ref={form} method="post" className="flex flex-col gap-4.5">
      <Section title="What’s wrong" strong>
        <Field label="In a few words" htmlFor="quick-name">
          <Input id="quick-name" name="name" required autoComplete="off" aria-describedby="quick-name-hint" className={BOX} />
          <p id="quick-name-hint" className={HINT}>
            The customer sees this when they pay.
          </p>
          {about("name")}
        </Field>
        <Field label="Details for whoever goes (optional)" htmlFor="quick-details">
          <Textarea
            id="quick-details"
            name="workDetails"
            rows={2}
            className="rounded-none bg-paper"
            onChange={(event) => {
              setDetails(charCount(event.currentTarget.value.trim()));
            }}
          />
          {details > WORK_DETAILS_MAX * 0.9 && (
            <p aria-live="polite" className={cn(HINT, details > WORK_DETAILS_MAX && "text-danger")}>
              {details.toLocaleString("en-US")} of {WORK_DETAILS_MAX.toLocaleString("en-US")}
            </p>
          )}
          {about("workDetails")}
        </Field>
      </Section>

      <CustomerFields idPrefix="quick-customer" showInvite={false} quick />
      {about("customer")}

      <Section title="Where">
        <Address />
        {about("address")}
      </Section>

      <Section title="Who’s going">
        {crew.map((c) => (
          <label key={c.id} className="flex min-h-[52px] cursor-pointer items-center gap-3 border border-line px-3 py-1.5 text-[15px] font-medium has-checked:border-accent has-checked:bg-(--cc-raised) has-checked:font-semibold">
            <input type="checkbox" name="going" value={c.id} onChange={readGoing} className="m-0 size-[18px] accent-(--color-accent)" />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {c.name}
              <span className="block text-[13px] font-normal text-ink-muted">{roleLabel(c.role)}</span>
            </span>
          </label>
        ))}
        <p className={HINT}>{crew.length === 0 ? "Nobody on the crew has an account yet, so this one is yours or the office’s." : "Tick nobody if you’re going yourself. Whoever you tick can take the payment."}</p>
        {about("going")}
      </Section>

      <Section title="When">
        <DayAndTime idPrefix="quick" day={today} time="" />
        {about("when")}
      </Section>

      <Section title="Total">
        <Field label="Amount (optional)" htmlFor="quick-total">
          <Input id="quick-total" name="total" inputMode="decimal" autoComplete="off" placeholder="$0.00" className={cn(BOX, "tabular font-hud")} />
          <p className={HINT}>Leave it empty and {names === "" ? "whoever goes types" : going.length === 1 ? `${names} types` : `${names} type`} it at the house.</p>
          {about("total")}
        </Field>
      </Section>

      {error !== null && error.field === null && <FormMessage tone="error">{error.message}</FormMessage>}
      <Button type="submit" variant="accent" disabled={busy} className="panel-cut h-auto min-h-[54px] rounded-none text-[17px] font-semibold">
        {busy ? "Creating…" : "Create quick job"}
      </Button>
    </Form>
  );
}

function Section({ title, strong = false, children }: { title: string; strong?: boolean; children: ReactNode }) {
  return (
    <fieldset className={cn("panel-cut m-0 flex min-w-0 flex-col gap-3 border bg-surface p-3.5", strong ? "border-accent" : "border-line-strong")}>
      <legend className="hud px-1.5 text-[11px] font-semibold text-accent">{title}</legend>
      {children}
    </fieldset>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-[13px] text-ink-muted">
        {label}
      </label>
      {children}
    </div>
  );
}

/** Day and time, side by side; the server reads them in the company's time zone. */
export function DayAndTime({ idPrefix, day, time }: { idPrefix: string; day: string; time: string }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(8.75rem,1fr))] gap-2">
      <Field label="Day" htmlFor={`${idPrefix}-day`}>
        <Input id={`${idPrefix}-day`} name="day" type="date" required defaultValue={day} className={cn(BOX, "min-w-0 px-2.5 font-hud")} />
      </Field>
      <Field label="Time" htmlFor={`${idPrefix}-time`}>
        <Input id={`${idPrefix}-time`} name="time" type="time" required defaultValue={time} className={cn(BOX, "min-w-0 px-2.5 font-hud")} />
      </Field>
    </div>
  );
}

const NOT_FOUND = "We couldn’t find that address on the map. Check it, or create the job and place the pin from there.";

/**
 * The address, looked up when a box is left so a typo shows before anyone drives there. The server looks it up again
 * on save, as New job does, and the job is saved with or without a pin.
 */
function Address() {
  const wrapper = useRef<HTMLDivElement>(null);
  const asked = useRef("");
  const [changed, setChanged] = useState(false);
  const lookup = useFetcher<typeof geocodeAction>();
  const read = () => {
    const box = (name: string) => wrapper.current?.querySelector<HTMLInputElement>(`[name="${name}"]`)?.value.trim() ?? "";
    const value = (name: string) => (box(name) === "" ? null : box(name));
    return { address_line1: value("address_line1"), address_line2: null, city: value("city"), region: value("region"), postal_code: value("postal_code") };
  };
  function lookUp() {
    const address = read();
    const line = geocodeLine(address);
    if (line === null || normalizeLine(line) === asked.current) return;
    asked.current = normalizeLine(line);
    setChanged(false);
    const body = new FormData();
    for (const [key, value] of Object.entries(address)) body.set(key, value ?? "");
    // Nothing is saved, so nothing is reloaded (27 Dec 2026).
    void lookup.submit(body, { method: "post", action: "/api/geocode", defaultShouldRevalidate: false });
  }
  const answer = !changed && lookup.state === "idle" && lookup.data !== undefined && "status" in lookup.data ? lookup.data.status : null;
  const box = (name: string, label: string, autoComplete: string, max: number, required = false) => (
    <Field label={label} htmlFor={`quick-${name}`}>
      <Input id={`quick-${name}`} name={name} required={required} maxLength={max} autoComplete={autoComplete} className={cn(BOX, "min-w-0")} />
    </Field>
  );
  return (
    <div
      ref={wrapper}
      className="flex flex-col gap-3"
      onBlur={lookUp}
      onChange={() => {
        setChanged(true);
      }}
    >
      {/* The pin comes from the address, never from a map here. */}
      <input type="hidden" name="on_map" value="on" />
      <input type="hidden" name="lat" value="" />
      <input type="hidden" name="lng" value="" />
      {box("address_line1", "Street address", "off", 120, true)}
      <div className="grid grid-cols-[minmax(0,1fr)_3.9rem_5.5rem] gap-2">
        {box("city", "Town", "off", 120)}
        {box("region", "State", "off", 120)}
        {box("postal_code", "ZIP", "off", 20)}
      </div>
      <p role="status" className={cn("m-0 text-[13px] leading-snug empty:hidden", answer === "found" ? "text-success" : "text-ink-muted")}>
        {lookup.state !== "idle" ? "Finding it on the map…" : answer === "found" ? "Found on the map" : answer === "not_found" ? NOT_FOUND : answer === "unavailable" ? "The map lookup didn’t answer. Creating the job tries again." : ""}
      </p>
    </div>
  );
}
