import { useState, type ReactNode } from "react";
import { Link, Navigate } from "react-router";
import { Button } from "~/components/ui/button";
import { CopyLink } from "~/components/ui/copy-link";
import { normalizePhone, telUrl } from "~/lib/leads";
import { formatCents } from "~/lib/money";
import { usePageRunning } from "~/lib/page-running";
import { firstNames, readTotal, takePanel, TOTAL_WORDS, type Signal, type TakeScreen, type TakeStep } from "~/lib/quick-jobs";
import { useTakeWatch } from "~/lib/use-take-watch";
import { cn } from "~/lib/utils";

const TEXT = "m-0 text-[17px] leading-[1.45] text-ink";
const BIG = "h-auto min-h-[60px] w-full rounded-none px-3 py-2 text-[17px] font-semibold whitespace-normal in-data-[theme=daylight]:h-auto";
const PLAIN = "h-auto min-h-[54px] w-full rounded-none bg-transparent px-3 py-2 text-[17px] font-semibold whitespace-normal in-data-[theme=daylight]:h-auto";
const CHECKING = "Checking…";
const TITLE = "m-0 font-heading text-[29px] leading-[1.15] font-bold text-ink [overflow-wrap:anywhere]";

export type TakeViewProps = {
  screen: TakeScreen;
  signal: Signal;
  step: TakeStep;
  /** The total this person has said yes to: only its code shows. */
  shown: string | null;
  /** What is in the total box. */
  typed: string;
  /** The office's phone as company settings have it; null hides every way to call. */
  phone: string | null;
  /** Crew call the office about a check or cash; owner and office record it on the job. */
  crew: boolean;
  back: string;
  running: boolean;
  saving: boolean;
  error: string | null;
  onTyped: (text: string) => void;
  onStep: (step: TakeStep) => void;
  onShow: () => void;
  onSet: (cents: number, replaces: string | null) => void;
  onCheck: () => void;
};

/**
 * Take payment (Phase 5B spec §6; locked mockups Main and CrewStates): whoever is at the house types the total, checks
 * it, shows the code and sees for certain whether it is paid. Paid comes only from the server's answer, and with no
 * answer to go by the screen says it can't tell.
 */
export function TakePayment({ first, phone, back, crew }: { first: TakeScreen; phone: string | null; back: string; crew: boolean }) {
  const { screen, signal, gone, setTotal, check } = useTakeWatch(first);
  const [step, setStep] = useState<TakeStep>({ at: "main" });
  const [shown, setShown] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = usePageRunning();
  // Taken off the job, or it is no longer there to be paid.
  if (gone) return <Navigate to={back} replace />;

  async function save(cents: number, replaces: string | null) {
    if (saving) return;
    setSaving(true);
    setError(null);
    const answer = await setTotal({ cents, replaces });
    setSaving(false);
    if (answer === null) {
      setError("That didn’t go through. Check your signal, then try again.");
      return;
    }
    if (answer.kind === "gone") return;
    const total = answer.screen.total;
    if (answer.refused === null && total?.amountCents === cents) {
      setShown(total.invoice);
      setStep({ at: "main" });
      return;
    }
    setError(answer.refused);
    // Someone else's total is there now: it is shown, and asked about, before any code.
    if (total !== null && total.invoice !== replaces) setStep({ at: "main" });
  }

  return (
    <TakePaymentView
      {...{ screen, signal, step, shown, typed, phone, crew, back, running, saving, error }}
      onTyped={(text) => {
        setTyped(text);
        setError(null);
      }}
      onStep={(next) => {
        setError(null);
        setStep(next);
      }}
      onShow={() => {
        setError(null);
        setShown(screen.total?.invoice ?? null);
      }}
      onSet={(cents, replaces) => void save(cents, replaces)}
      onCheck={check}
    />
  );
}

export function TakePaymentView(props: TakeViewProps) {
  const { screen, signal, step, shown, typed, phone, crew, back, running, saving, error, onTyped, onStep, onShow, onSet, onCheck } = props;
  const { total, code, face } = screen;
  const panel = takePanel(screen, signal, step, shown);
  const customer = screen.customerName === null ? null : firstNames([screen.customerName]);
  const Who = customer ?? "The customer";
  const who = customer ?? "the customer";
  const balance = total === null ? "" : formatCents(total.balanceCents);
  // Once a check has paid part of it, the total stays as it is.
  const changeable = total !== null && total.balanceCents === total.amountCents;
  const main = crew ? ("primary" as const) : ("accent" as const);

  const change = () => {
    if (total === null) return;
    onTyped(formatCents(total.amountCents));
    onStep({ at: "change", invoice: total.invoice, cents: total.amountCents });
  };
  const showAgain = (variant: "primary" | "accent" | "secondary") => (
    <Button variant={variant} className={variant === "secondary" ? PLAIN : BIG} onClick={() => { onStep({ at: "code", face }); }}>
      Show the code again
    </Button>
  );
  const notByCard = (
    <Button variant="secondary" className={PLAIN} onClick={() => { onStep({ at: "not-card" }); }}>
      Not by card?
    </Button>
  );
  const call = (words: string, first = false) =>
    phone !== null && (
      <Button asChild variant={first ? main : "secondary"} className={first ? BIG : PLAIN}>
        <a href={telUrl(normalizePhone(phone) ?? phone.replace(/\D/g, ""))}>{words}</a>
      </Button>
    );
  const amount = (
    <div className="flex flex-col gap-1 text-center">
      <h1 className="m-0 font-sans text-lg leading-snug font-medium tracking-normal text-ink [overflow-wrap:anywhere]">{screen.name}</h1>
      <span className="tabular font-hud text-[clamp(2.25rem,13vw,3.5rem)] leading-[1.05] font-semibold">{balance}</span>
      {!changeable && total !== null && <span className="text-[15px] text-ink-muted">still to pay of {formatCents(total.amountCents)}</span>}
    </div>
  );
  const refusal = error !== null && (
    <p role="alert" className="m-0 border border-danger bg-danger/10 px-3.5 py-2.5 text-[17px] leading-snug text-danger">
      {error}
    </p>
  );

  const standing = face === "declined" ? `${Who}’s card was declined` : face === "paying" ? `${Who} is paying now` : "Waiting for them to scan";
  // Always on the page, so a screen reader hears it change; a line that arrives with its panel often goes unsaid.
  const said =
    panel === "paid"
      ? `Paid ${total === null ? "" : formatCents(total.amountCents)}`
      : panel === "unknown"
        ? "Can’t check right now"
        : panel === "code" || panel === "paying" || panel === "declined"
          ? signal === "current"
            ? standing
            : CHECKING
          : "";

  let body: ReactNode;
  switch (panel) {
    case "type": {
      body = (
        <TotalBox
          id="take-total"
          label="Total for this job"
          name={screen.name}
          typed={typed}
          running={running}
          onTyped={onTyped}
          problem={refusal}
          note="Everything included. The customer pays exactly this."
          onCents={(cents) => { onStep({ at: "check", cents }); }}
        >
          <Button type="submit" variant={main} disabled={!running} className={BIG}>
            Next
          </Button>
        </TotalBox>
      );
      break;
    }
    case "check":
    case "confirm": {
      const cents = panel === "check" && step.at === "check" ? step.cents : (total?.balanceCents ?? 0);
      body = (
        <>
          <h1 className={TITLE}>Charge {formatCents(cents)}?</h1>
          {refusal}
          <p className={cn(TEXT, "[overflow-wrap:anywhere]")}>
            {screen.customerName ?? "The customer"} will see <strong>{screen.name}</strong> and <strong className="tabular font-hud">{formatCents(cents)}</strong>.
          </p>
          <p className={TEXT}>You can change it until it’s paid.</p>
          <Button
            variant={main}
            className={BIG}
            disabled={saving}
            onClick={() => {
              if (panel === "check") onSet(cents, null);
              else onShow();
            }}
          >
            {saving ? "Saving…" : "Yes, show the code"}
          </Button>
          {panel === "check" ? (
            <Button variant="secondary" className={PLAIN} disabled={saving} onClick={() => { onStep({ at: "main" }); }}>
              Go back
            </Button>
          ) : (
            changeable && (
              <Button variant="secondary" className={PLAIN} onClick={change}>
                Change total
              </Button>
            )
          )}
        </>
      );
      break;
    }
    case "code":
      body = (
        <>
          {amount}
          {code !== null && (
            <section aria-label="Payment code" className="panel-cut bg-ink p-0.5">
              {/* White and black whatever the brand: a camera has to read it in a dark hallway. */}
              <div className="panel-cut flex flex-col items-center gap-3 bg-white px-4 pt-5 pb-5 text-black">
                <svg role="img" aria-label={`Code the customer scans to pay ${balance}`} viewBox={`0 0 ${String(code.size)} ${String(code.size)}`} shapeRendering="crispEdges" className="block aspect-square w-full max-w-[19rem]">
                  <path d={code.path} fill="#000000" />
                </svg>
                <p className="m-0 text-center text-lg leading-snug font-semibold text-balance">Have them point their phone’s camera here</p>
              </div>
            </section>
          )}
          <Strip signal={signal} tone={face === "declined" ? "bad" : face === "paying" ? "busy" : "wait"}>
            {standing}
          </Strip>
          {code !== null && <CopyLink url={code.link} label="The customer’s payment link" text="Copy link to text it" variant={main} buttonClassName={BIG} />}
          <div className={cn("grid gap-2.5", changeable && "grid-cols-2")}>
            {changeable && (
              <Button variant="secondary" className={PLAIN} onClick={change}>
                Change total
              </Button>
            )}
            {notByCard}
          </div>
        </>
      );
      break;
    case "paying":
      body = (
        <>
          {amount}
          <Strip signal={signal} tone="busy">{standing}</Strip>
          <p className={TEXT}>Wait for this screen to say Paid before you leave.</p>
          {showAgain("secondary")}
        </>
      );
      break;
    case "declined":
      body = (
        <>
          {amount}
          <Strip signal={signal} tone="bad">{standing}</Strip>
          <p className={TEXT}>They can try another card on their own phone. Nothing was charged.</p>
          {showAgain(main)}
          {notByCard}
        </>
      );
      break;
    case "unknown":
      body = (
        <>
          {amount}
          <Strip signal="current" tone="busy">Can’t check right now</Strip>
          <p className={TEXT}>We can’t tell if this is paid. Check your signal, or ask to see {who}’s phone: the page there says Paid if it went through.</p>
          <Button variant={main} className={BIG} onClick={onCheck}>
            Try again
          </Button>
          {crew && call("Call the office")}
        </>
      );
      break;
    case "paid":
      body = (
        <>
          <div className="flex min-h-[300px] flex-col items-center justify-center gap-2.5 bg-success p-5 text-center text-paper">
            <svg width="76" height="76" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4.5 12.5l5 5 10-11" />
            </svg>
            <h1 className="m-0 font-heading text-[46px] leading-none font-bold">Paid</h1>
            <span className="tabular font-hud text-3xl font-semibold">{total === null ? "" : formatCents(total.amountCents)}</span>
            <span className="text-[17px]">{screen.paid}</span>
          </div>
          <p className={TEXT}>Job complete.{screen.paidByCard && ` The receipt is on ${who}’s phone.`}</p>
          <Back to={back} crew={crew} variant={main} />
        </>
      );
      break;
    case "called_off":
      body = (
        <>
          <h1 className={TITLE}>This job was called off</h1>
          <p className={TEXT}>Don’t take a payment for it.</p>
          <Back to={back} crew={crew} variant={main} />
        </>
      );
      break;
    case "cards_off":
      body = (
        <>
          {amount}
          <Strip signal="current" tone="busy">Cards can’t be taken right now</Strip>
          <p className={TEXT}>{crew ? "Call the office before you take a check or cash. They record it." : "Record a check or cash on the job instead."}</p>
          {crew ? call("Call the office", true) : <Back to={back} crew={crew} variant={main} />}
        </>
      );
      break;
    case "not-card":
      body = (
        <>
          <h1 className={TITLE}>Check or cash</h1>
          <p className={TEXT}>{crew ? "Call the office before you take it. They record it, and this job shows as paid." : "Record it on the job, with Record a check or cash, and it shows as paid."}</p>
          {crew ? (
            call(`Call ${phone ?? ""}`, true)
          ) : (
            <Button asChild variant={main} className={BIG}>
              <Link to={back}>Record it on the job</Link>
            </Button>
          )}
          <Button variant="secondary" className={PLAIN} onClick={() => { onStep({ at: "main" }); }}>
            Back to the code
          </Button>
        </>
      );
      break;
    case "change": {
      if (step.at !== "change") break;
      const cents = readTotal(typed);
      const { invoice } = step;
      const was = formatCents(step.cents);
      body = (
        <TotalBox
          id="take-new-total"
          title="Change the total"
          label="New total"
          typed={typed}
          running={running}
          onTyped={onTyped}
          problem={refusal}
          note={`The code for ${was} stops working. ${Who} scans a new one.`}
          onCents={(next) => { onSet(next, invoice); }}
        >
          <Button type="submit" variant={main} disabled={!running || saving} className={BIG}>
            {saving ? "Saving…" : cents === null ? "Change total" : `Change to ${formatCents(cents)}`}
          </Button>
          <Button variant="secondary" className={PLAIN} disabled={saving} onClick={() => { onStep({ at: "main" }); }}>
            Keep {was}
          </Button>
        </TotalBox>
      );
      break;
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4">
      <Link to={back} className="inline-flex min-h-12 items-center self-start text-[17px] font-semibold text-ink no-underline">
        ← {crew ? "Today" : "The job"}
      </Link>
      {/* Each panel starts fresh, so a button never fades into the next panel's and a second tap can't carry over. */}
      <div key={panel} className="flex flex-col gap-4">
        {body}
      </div>
      <p role="status" className="sr-only">
        {said}
      </p>
    </div>
  );
}

function Back({ to, crew, variant }: { to: string; crew: boolean; variant: "primary" | "accent" }) {
  return (
    <Button asChild variant={variant} className={BIG}>
      <Link to={to}>{crew ? "Back to Today" : "Back to the job"}</Link>
    </Button>
  );
}

const TONES = {
  wait: ["border-ink text-ink", "border-2 border-accent"],
  busy: ["border-accent bg-accent/15 text-ink", "bg-accent"],
  bad: ["border-danger bg-danger/10 text-danger", null],
} as const;

/** Where the payment stands. Coming back to the screen it says Checking, never the last answer. */
function Strip({ signal, tone, children }: { signal: Signal; tone: keyof typeof TONES; children: ReactNode }) {
  const checking = signal !== "current";
  const [frame, dot] = TONES[checking ? "wait" : tone];
  return (
    <div className={cn("flex min-h-14 items-center gap-3 border px-4 py-2 text-lg leading-snug font-semibold", frame)}>
      {dot !== null && <span aria-hidden="true" className={cn("size-3.5 shrink-0 rounded-full", dot)} />}
      <span className="min-w-0 [overflow-wrap:anywhere]">{checking ? CHECKING : children}</span>
    </div>
  );
}

function TotalBox({
  id, title, name, label, typed, running, note, problem, onTyped, onCents, children,
}: {
  id: string;
  title?: string;
  /** The job's name, over the first total. */
  name?: string;
  label: string;
  typed: string;
  running: boolean;
  note: string;
  problem: ReactNode;
  onTyped: (text: string) => void;
  onCents: (cents: number) => void;
  children: ReactNode;
}) {
  const [wrong, setWrong] = useState(false);
  return (
    <form
      method="post"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const cents = readTotal(typed);
        setWrong(cents === null);
        if (cents !== null) onCents(cents);
      }}
      className="flex flex-col gap-4"
    >
      {title !== undefined && <h1 className={TITLE}>{title}</h1>}
      {name !== undefined && <h1 className="m-0 text-center font-sans text-lg leading-snug font-medium tracking-normal text-ink [overflow-wrap:anywhere]">{name}</h1>}
      <div className="flex flex-col gap-2">
        <label htmlFor={id} className="text-[17px] font-semibold text-ink">
          {label}
        </label>
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          value={typed}
          readOnly={!running}
          aria-invalid={wrong}
          aria-describedby={wrong ? `${id}-wrong` : undefined}
          onChange={(event) => {
            setWrong(false);
            onTyped(event.target.value);
          }}
          className="tabular min-h-[76px] w-full border-2 border-ink bg-surface px-3.5 font-hud text-[38px] font-semibold text-ink"
        />
        {wrong && (
          <p id={`${id}-wrong`} role="alert" className="m-0 text-[17px] leading-snug text-danger">
            {TOTAL_WORDS}
          </p>
        )}
      </div>
      {problem}
      <p className={TEXT}>{note}</p>
      {children}
    </form>
  );
}
