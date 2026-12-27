import { useEffect, useRef, useState, type ReactNode } from "react";
import { ContractDocument } from "~/components/contract/ContractDocument";
import { SignBox } from "~/components/contract/SignBox";
import { initialKeys, type SignerContract } from "~/lib/contracts";
import { formatLeadTime } from "~/lib/leads";
import { cn } from "~/lib/utils";

/** Who signs after this person, in words (locked mockup SignPhone). */
function nextText(contract: SignerContract, companyName: string): string {
  if (contract.request.role === "owner") return "You sign last: signing makes the contract final.";
  // Everyone else's unsigned request; their own is one of the pending homeowners, so it comes off by name once.
  const others = contract.signers.filter((s) => s.role === "homeowner" && s.status === "pending").map((s) => s.name);
  const own = others.indexOf(contract.request.name ?? "");
  if (own !== -1) others.splice(own, 1);
  return others.length === 0 ? `Then ${companyName} countersigns.` : `${others.join(" and ")} signs from their own link; then ${companyName} countersigns.`;
}

/**
 * Review and sign (locked mockups SignPhone, ContractDesktop, SignStates): the contract beside, or on a phone above,
 * the box to sign it in. Once this person's signature isn't awaited, `state` says why and the contract stays readable.
 * Key it by the request: initials typed on one revision never carry to another.
 */
export function ContractReview({
  contract,
  companyName,
  timeZone,
  state,
  canSign,
  busy,
  error,
  pdfHref,
  signerName = contract.request.name ?? "",
}: {
  contract: SignerContract;
  companyName: string;
  timeZone: string;
  state: ReactNode;
  canSign: boolean;
  busy: boolean;
  error: string | null;
  pdfHref: string;
  /** The owner's request names nobody until it is signed, so their page gives the signed-in owner. */
  signerName?: string;
}) {
  const { view, request } = contract;
  const [initials, setInitials] = useState<Record<string, string>>(() => Object.fromEntries(initialKeys(view).filter((k) => request.initialsRequired.includes(k)).map((k) => [k, ""])));
  // Typing and drawing count only once React runs in the browser; until then the fields stay off.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setReady(true);
  }, []);
  // Signing (or a refusal because the contract was replaced) happens far down the page: show the answer, at the top.
  const couldSign = useRef(canSign);
  useEffect(() => {
    if (couldSign.current && !canSign) window.scrollTo({ top: 0 });
    couldSign.current = canSign;
  }, [canSign]);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-y-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:grid-rows-[auto_1fr] lg:gap-x-8">
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <span className="hud text-[11px] text-accent">
            Contract · revision {view.revision}
            {canSign && " · for your signature"}
          </span>
          {canSign && (
            <a href={pdfHref} className="-my-3 inline-flex min-h-11 shrink-0 items-center text-sm text-accent underline underline-offset-4 lg:hidden">
              Download PDF
            </a>
          )}
        </div>
        <h1 className="m-0 font-heading text-[28px] leading-tight font-semibold text-ink [overflow-wrap:anywhere] lg:text-[40px]">{view.title}</h1>
        <span className="text-[15px] text-ink-muted [overflow-wrap:anywhere]">
          {view.address !== null && `${view.address} · `}sent {formatLeadTime(view.sentAt, timeZone)}
        </span>
      </div>
      <div className={cn("min-w-0", !canSign && "order-1 lg:order-none")}>
        <ContractDocument
          view={view}
          initials={canSign ? initials : null}
          disabled={!ready || busy}
          onInitials={(key, value) => {
            setInitials((all) => ({ ...all, [key]: value }));
          }}
        />
      </div>
      <aside className="flex min-w-0 flex-col gap-3 lg:col-start-2 lg:row-span-2 lg:row-start-1" aria-label={canSign ? "Sign" : "Where it stands"}>
        {canSign ? (
          <>
            <SignBox
              signerName={signerName}
              totalCents={view.totalCents}
              sha256={view.sha256}
              initials={initials}
              next={nextText(contract, companyName)}
              submitLabel={request.role === "owner" ? "Countersign the contract" : "Sign the contract"}
              busy={busy}
              ready={ready}
              error={error}
            />
            <a href={pdfHref} className="hidden min-h-11 items-center text-sm text-accent underline underline-offset-4 lg:inline-flex">
              Download the contract (PDF)
            </a>
          </>
        ) : (
          state
        )}
      </aside>
    </div>
  );
}
