import type { ReactNode } from "react";
import { Link } from "react-router";
import type { SignerContract } from "~/lib/contracts";
import { formatLeadTime } from "~/lib/leads";
import { cn } from "~/lib/utils";

const CARD = "panel-cut flex flex-col gap-2.5 border bg-surface/90 p-4";
const HEADING = "m-0 font-heading text-[22px] leading-tight font-semibold text-ink";

function Tag({ tone, children }: { tone: "done" | "open" | "quiet"; children: ReactNode }) {
  return (
    <span
      className={cn(
        "hud shrink-0 self-center px-1.5 py-0.5 text-[10px]",
        tone === "done" ? "bg-success text-paper" : tone === "open" ? "border border-line-strong text-accent" : "border border-line text-ink-muted",
      )}
    >
      {children}
    </span>
  );
}

/** Where everyone stands: the homeowners by name, then the company, which countersigns last. */
function SignerList({ contract, companyName }: { contract: SignerContract; companyName: string }) {
  return (
    <ul className="m-0 flex list-none flex-col p-0 text-[15px] text-ink">
      {contract.signers.map((s, i) => (
        <li key={i} className="flex justify-between gap-3 border-b border-line py-1.5 last:border-b-0">
          <span className="min-w-0 [overflow-wrap:anywhere]">{s.role === "owner" ? companyName : s.name}</span>
          {s.status === "signed" ? <Tag tone="done">Signed</Tag> : s.role === "owner" ? <Tag tone="quiet">Countersigns last</Tag> : <Tag tone="open">Not yet</Tag>}
        </li>
      ))}
    </ul>
  );
}

function Notice({ title, children, strong = false }: { title: string; children: ReactNode; strong?: boolean }) {
  return (
    <section className={cn("flex flex-col gap-1.5 border p-3.5", strong ? "border-line-strong" : "border-line")} role="status">
      <h2 className="m-0 font-heading text-lg font-semibold text-ink">{title}</h2>
      {children}
    </section>
  );
}

const TEXT = "m-0 text-[15px] leading-normal text-ink";

/**
 * What a contract that isn't waiting for this person's signature says (locked mockup SignStates): signed and waiting,
 * signed by everyone, cancelled, replaced or withdrawn. Null while it still waits for them.
 */
export function ContractState({
  contract,
  companyName,
  phone,
  timeZone,
  pdfHref,
  newer,
}: {
  contract: SignerContract;
  companyName: string;
  phone: string | null;
  timeZone: string;
  pdfHref: (copy: "sent" | "signed") => string;
  /** The current revision, when this one was replaced and this person signs that one too. */
  newer: { href: string; sentAt: string } | null;
}) {
  const { request, contractStatus } = contract;
  const call = phone === null ? "Questions? Contact the office." : `Questions? Call ${phone}.`;
  if (!contract.current) {
    return (
      <Notice title="This contract was replaced" strong>
        <p className={TEXT}>
          {companyName} sent a new version{newer !== null && ` on ${formatLeadTime(newer.sentAt, timeZone)}`}. Any signature on this one no longer counts.
        </p>
        {newer !== null && (
          <Link to={newer.href} className="inline-flex min-h-11 items-center text-[15px] text-accent underline underline-offset-4">
            Open the new version
          </Link>
        )}
      </Notice>
    );
  }
  if (contractStatus === "withdrawn") {
    return (
      <Notice title="This contract was withdrawn">
        <p className={TEXT}>It can&apos;t be signed. {call}</p>
      </Notice>
    );
  }
  if (contractStatus === "executed" || contractStatus === "cancelled") {
    const countersigned = contract.signers.find((s) => s.role === "owner")?.signedAt ?? null;
    const cancelled = contractStatus === "cancelled";
    return (
      <section className={cn(CARD, cancelled ? "border-line-strong" : "border-accent")} role="status">
        {cancelled ? <Tag tone="open">Cancelled</Tag> : <Tag tone="done">Fully signed</Tag>}
        <h2 className={HEADING}>{cancelled ? "This contract was cancelled" : "Your contract is signed by everyone"}</h2>
        {countersigned !== null && (
          <p className="tabular m-0 font-hud text-[13px] leading-normal text-ink-muted">
            Countersigned {formatLeadTime(countersigned, timeZone)} · fingerprint {contract.view.sha256.slice(0, 4)}…{contract.view.sha256.slice(-4)}
          </p>
        )}
        {contract.executedPdfFileId !== null && (
          <a
            href={pdfHref("signed")}
            className="panel-cut flex min-h-12 items-center justify-center gap-2 bg-accent px-3 text-[15px] font-semibold text-accent-ink no-underline hover:bg-accent/90"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M12 4v11m-5-5 5 5 5-5M5 20h14" />
            </svg>
            Download signed contract
          </a>
        )}
        <span className="text-[13px] text-ink-muted">{cancelled ? `The signed copy stays here for your records. ${call}` : "The signed copy stays here in your portal."}</span>
      </section>
    );
  }
  if (request.status !== "signed") return null;
  return (
    <section className={cn(CARD, "border-line-strong")} role="status">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className={HEADING}>You signed</h2>
        {request.signedAt !== null && <span className="tabular font-hud text-xs text-ink-muted">{formatLeadTime(request.signedAt, timeZone)}</span>}
      </div>
      <SignerList contract={contract} companyName={companyName} />
      <p className="m-0 text-[13px] leading-normal text-ink-muted">
        {contractStatus === "signed" ? "Everyone has signed. The signed copy will be here in a few minutes." : "The signed copy will be here as soon as the last signature is in."}
      </p>
      <a href={pdfHref("sent")} className="inline-flex min-h-11 items-center text-sm text-accent underline underline-offset-4">
        Download the contract as sent (PDF)
      </a>
    </section>
  );
}
