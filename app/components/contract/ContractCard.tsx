import type { ReactNode } from "react";
import { Form, Link } from "react-router";
import { Panel } from "~/components/command/Panel";
import { CancelContractForm, WithdrawContractForm } from "~/components/contract/CancelContractForm";
import { Button } from "~/components/ui/button";
import { CopyLink } from "~/components/ui/copy-link";
import { formatDate } from "~/lib/clock";
import { nameList, type ContractCard as Card } from "~/lib/contracts";
import { formatCents } from "~/lib/money";
import { cn } from "~/lib/utils";

const LINK = "flex min-h-11 items-center justify-center border border-line-strong px-2 text-center text-[13px] text-ink no-underline hover:border-accent";
const NOTE = "m-0 text-xs leading-normal text-ink-muted";
const KEY = "text-ink-muted";
type Tone = "act" | "done" | "quiet";

function Tag({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={cn("hud shrink-0 px-1.5 py-0.5 text-[10px]", tone === "act" ? "bg-accent text-accent-ink" : tone === "done" ? "bg-success text-paper" : "border border-line-strong text-accent")}>
      {children}
    </span>
  );
}

/**
 * The job panel's Contract card (locked mockup Panels; spec §7), on jobs won from a lead: Prepare, then who has opened
 * and signed with each homeowner's link, countersign for an owner, and once executed the signed PDF, who got their
 * copy, and Cancel for an owner.
 */
export function ContractCard({
  card,
  jobId,
  isOwner,
  signLinks,
  billing,
  timeZone,
  busy,
  message,
  refusal,
}: {
  card: Card;
  jobId: string;
  isOwner: boolean;
  /** Each homeowner's signing address, by request. */
  signLinks: Record<string, string>;
  /** Where billing stands ("Deposit sent today"), once the contract is executed. */
  billing: string | null;
  timeZone: string;
  busy: boolean;
  /** What the last action or the page before said, shown on the card. */
  message: ReactNode;
  /** The last action's refusal, shown in the pop-up it was made from. */
  refusal: ReactNode;
}) {
  const { contract } = card;
  const preparePath = `/office/jobs/${jobId}/contract`;
  /** "Dec 19", in the company's time zone. */
  const day = (iso: string) => formatDate(new Date(iso), timeZone).replace(/, \d{4}$/, "");
  const frame = (tag: ReactNode, body: ReactNode, className?: string) => (
    <Panel title="Contract" headingId="job-contract" aside={tag} className={className}>
      <div className="flex flex-col gap-2.5">
        {body}
        {message}
      </div>
    </Panel>
  );
  const prepare = (label: string) => (
    <Button asChild variant="accent" className="panel-cut min-h-12 w-full font-semibold">
      <Link to={preparePath}>{label}</Link>
    </Button>
  );
  const pdf = (label: string, copy: "sent" | "signed") =>
    contract?.revision == null ? null : (
      <a href={`/office/contracts/${contract.revision.id}/pdf?copy=${copy}`} target="_blank" rel="noreferrer" className={LINK}>
        {label}
      </a>
    );

  if (contract === null || contract.status === "draft") {
    const saved = contract?.draftSavedAt ?? null;
    return frame(
      saved === null ? undefined : <Tag tone="quiet">Draft</Tag>,
      <>
        <p className="m-0 text-[15px] leading-normal text-ink-muted">
          {saved === null ? "No contract yet. It starts from the price they agreed to." : `Draft saved ${day(saved)}. Nothing has been sent.`}
        </p>
        {prepare(saved === null ? "Prepare contract" : "Continue the contract")}
      </>,
    );
  }

  const { revision } = contract;
  if (contract.status === "withdrawn") {
    return frame(
      <Tag tone="quiet">Withdrawn</Tag>,
      <>
        {contract.withdrawn !== null && (
          <p className="m-0 text-[15px] leading-normal [overflow-wrap:anywhere]">
            Withdrawn {day(contract.withdrawn.at)}: {contract.withdrawn.reason}
          </p>
        )}
        {prepare("Prepare it again")}
        {pdf("View the withdrawn PDF", "sent")}
      </>,
    );
  }
  if (revision === null) return null;

  const homeowners = contract.signers.filter((s) => s.role === "homeowner");
  const owner = contract.signers.find((s) => s.role === "owner");
  const total = formatCents(revision.totalCents);

  if (contract.status === "executed" || contract.status === "cancelled") {
    const cancelled = contract.status === "cancelled";
    const nameOf = (email: string) => homeowners.find((s) => s.email === email)?.name ?? email;
    const held = contract.emailHeld;
    return frame(
      cancelled ? <Tag tone="quiet">Cancelled</Tag> : <Tag tone="done">Executed</Tag>,
      <>
        <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 gap-y-1 text-[13px]">
          <dt className={KEY}>Signed</dt>
          <dd className="tabular m-0 font-hud">
            {contract.executedAt === null ? "" : day(contract.executedAt)}
            {owner?.name != null && ` · ${owner.name}`}
          </dd>
          <dt className={KEY}>Price</dt>
          <dd className="tabular m-0 font-hud">{total}</dd>
          {billing !== null && !cancelled && (
            <>
              <dt className={KEY}>Billing</dt>
              <dd className="tabular m-0 font-hud [overflow-wrap:anywhere]">{billing}</dd>
            </>
          )}
          {revision.executedSha256 !== null && (
            <>
              <dt className={KEY}>Fingerprint</dt>
              <dd className="tabular m-0 font-hud">
                {revision.executedSha256.slice(0, 4)}…{revision.executedSha256.slice(-4)}
              </dd>
            </>
          )}
          {contract.cancelled !== null && (
            <>
              <dt className={KEY}>Cancelled</dt>
              <dd className="tabular m-0 font-hud">{day(contract.cancelled.at)}</dd>
              <dt className={KEY}>Agreed by</dt>
              <dd className="m-0 [overflow-wrap:anywhere]">{contract.cancelled.agreedBy}</dd>
              <dt className={KEY}>Reason</dt>
              <dd className="m-0 whitespace-pre-line [overflow-wrap:anywhere]">{contract.cancelled.reason}</dd>
              {contract.cancelled.settlement !== null && (
                <>
                  <dt className={KEY}>Settlement</dt>
                  <dd className="m-0 whitespace-pre-line [overflow-wrap:anywhere]">{contract.cancelled.settlement}</dd>
                </>
              )}
            </>
          )}
        </dl>
        <h3 className="hud m-0 text-[10px] font-normal text-ink-muted">Signed copy delivered</h3>
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13px]">
          {contract.deliveries.map((d) => (
            <li key={d.id} className="flex min-h-9 items-center justify-between gap-3">
              <span className="min-w-0 [overflow-wrap:anywhere]">{nameOf(d.email)}</span>
              <span className="flex shrink-0 items-center gap-2">
                <span className={d.status === "sent" ? "text-success" : d.status === "failed" ? "text-danger" : "text-ink-muted"}>
                  {d.status === "sent" ? `Emailed ${day(d.updatedAt)}` : d.status === "failed" ? "Failed" : held ? "Held" : "Sending"}
                </span>
                {card.messagesOn && !held && d.status !== "queued" && (
                  <Post intent="contract-resend-copy" name="deliveryId" value={d.id}>
                    <button type="submit" disabled={busy} aria-label={`Resend ${nameOf(d.email)}'s signed copy`} className="min-h-9 cursor-pointer text-accent underline underline-offset-4">
                      Resend
                    </button>
                  </Post>
                )}
              </span>
            </li>
          ))}
        </ul>
        {held && <HeldEmails contractId={contract.id} messagesOn={card.messagesOn} busy={busy} what="the signed copies" />}
        <div className={cn("grid gap-1.5", isOwner && !cancelled ? "grid-cols-2" : "grid-cols-1")}>
          {pdf("Signed PDF", "signed")}
          {isOwner && !cancelled && <CancelContractForm contractId={contract.id} busy={busy} message={refusal} />}
        </div>
        <p className={NOTE}>{cancelled ? "The signed contract is kept for the record." : "Changes to an executed contract go through change orders."}</p>
      </>,
      cancelled ? undefined : "border-success",
    );
  }

  if (contract.status === "signed") {
    return frame(
      <Tag tone="done">Signed</Tag>,
      <p className="m-0 text-[15px] leading-normal">Everyone has signed revision {revision.number}. The signed copy is being made; it shows here in a few minutes.</p>,
      "border-success",
    );
  }

  // Sent: homeowners sign first, then an owner.
  const signed = homeowners.filter((s) => s.status === "signed");
  const ready = signed.length === homeowners.length;
  const actions = (
    <div className="grid grid-cols-3 gap-1.5">
      {pdf("View PDF", "sent")}
      <Link to={preparePath} className={LINK}>
        Revise
      </Link>
      <WithdrawContractForm contractId={contract.id} busy={busy} message={refusal} />
    </div>
  );
  if (ready) {
    return frame(
      isOwner ? <Tag tone="act">Your turn</Tag> : <Tag tone="quiet">Sent</Tag>,
      <>
        <p className="m-0 text-[15px] leading-normal [overflow-wrap:anywhere]">
          {nameList(signed.map((s) => s.name ?? ""))} {signed.length === 1 ? "has" : "have"} signed revision {revision.number}.
        </p>
        <span className="tabular font-hud text-[28px] leading-tight font-semibold">{total}</span>
        {isOwner ? (
          <Button asChild variant="accent" className="panel-cut min-h-12 w-full font-semibold">
            <Link to={`/office/jobs/${jobId}/countersign`}>Review and countersign</Link>
          </Button>
        ) : (
          <p className="m-0 text-[15px] text-accent">Waiting for an owner to countersign.</p>
        )}
        {actions}
      </>,
      isOwner ? "border-accent" : undefined,
    );
  }
  return frame(
    contract.emailHeld ? <Tag tone="quiet">Emails held</Tag> : <Tag tone="act">Sent</Tag>,
    <>
      <span className="tabular font-hud text-[13px] text-ink-muted">
        Revision {revision.number}
        {revision.sentAt !== null && ` · sent ${day(revision.sentAt)}`} · {total}
      </span>
      {contract.emailHeld && <HeldEmails contractId={contract.id} messagesOn={card.messagesOn} busy={busy} what="the emails" />}
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {homeowners.map((s) => {
          const link = signLinks[s.requestId];
          const name = s.name ?? s.email ?? "";
          return (
            <li key={s.requestId} className="flex flex-col gap-1.5 border border-line px-2.5 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 text-sm font-semibold [overflow-wrap:anywhere]">{name}</span>
                {s.status === "signed" ? (
                  <Tag tone="done">Signed{s.signedAt !== null && ` ${day(s.signedAt)}`}</Tag>
                ) : (
                  <Tag tone="quiet">{s.openedAt === null ? "Not opened" : "Opened"}</Tag>
                )}
              </div>
              {s.status !== "signed" && link !== undefined && (
                <div className={cn("grid items-start gap-1.5", card.messagesOn && !contract.emailHeld && "grid-cols-2")}>
                  <CopyLink url={link} label={`${name}'s signing link`} accessibleName={`Copy ${name}'s link`} variant="secondary" buttonClassName="rounded-none text-[13px] font-normal" />
                  {card.messagesOn && !contract.emailHeld && (
                    <Post intent="contract-resend" name="requestId" value={s.requestId}>
                      <Button type="submit" variant="secondary" className="w-full rounded-none text-[13px] font-normal" disabled={busy} aria-label={`Resend ${name}'s email`}>
                        Resend email
                      </Button>
                    </Post>
                  )}
                </div>
              )}
            </li>
          );
        })}
        <li className="flex items-center justify-between border border-dashed border-line px-2.5 py-2">
          <span className="text-sm text-ink-muted">An owner countersigns</span>
          <span className="hud text-[10px] text-ink-muted">Last</span>
        </li>
      </ul>
      {actions}
      {signed.length > 0 && (
        <p className={NOTE}>
          Revise after a signature makes revision {revision.number + 1}; {nameList(signed.map((s) => s.name ?? ""))} {signed.length === 1 ? "signs" : "sign"} again.
        </p>
      )}
    </>,
  );
}

/** Emails that wait: Postgres refuses to send them while homeowner emails are off, so the button waits for that. */
function HeldEmails({ contractId, messagesOn, busy, what }: { contractId: string; messagesOn: boolean; busy: boolean; what: string }) {
  if (!messagesOn) {
    return (
      <p className="m-0 text-[13px] leading-normal text-ink-muted">
        Homeowner emails are off, so {what} are held.{" "}
        <Link to="/office/settings/leads" className="text-accent underline underline-offset-4">
          Turn them on
        </Link>{" "}
        to send {what} from here{what === "the emails" && ", or copy each signer's link"}.
      </p>
    );
  }
  return (
    <>
      <p className="m-0 text-[13px] leading-normal text-ink-muted">Homeowner emails were off when this was sent, so {what} are held.</p>
      <Post intent="contract-send-emails" name="contractId" value={contractId}>
        <Button type="submit" variant="secondary" className="w-full rounded-none" disabled={busy}>
          Send emails
        </Button>
      </Post>
    </>
  );
}

function Post({ intent, name, value, children }: { intent: string; name: string; value: string; children: ReactNode }) {
  return (
    <Form method="post" preventScrollReset>
      <input type="hidden" name="intent" value={intent} />
      <input type="hidden" name={name} value={value} />
      {children}
    </Form>
  );
}
