import { useState } from "react";
import { fieldClass } from "~/components/ui/input";
import { formatLeadTime } from "~/lib/leads";
import { formatCents } from "~/lib/money";
import type { ProposalSection } from "~/lib/proposals";
import { cn } from "~/lib/utils";

const KEY = "hud text-[10px] text-ink-muted";

export type InPersonCandidate = {
  id: string;
  versionNumber: number;
  sentAt: string;
  status: "open" | "declined" | "replaced";
  expired: boolean;
  sections: ProposalSection[];
};

function candidateNote(c: InPersonCandidate): string {
  if (c.status === "replaced") return " · replaced";
  if (c.status === "declined") return " · declined";
  return c.expired ? " · expired" : "";
}

/**
 * Win · agreed in person (locked mockup Panels; spec §6.6): when proposals were sent and none was accepted in the
 * portal, Win asks which sent proposal they agreed to and the option in each section, and records it as accepted in
 * person by the signed-in person. Its fields post with the Win form (`inPersonProposal`, `pick:<sectionId>`).
 */
export function WinInPerson({ candidates, timeZone, recordedBy }: { candidates: InPersonCandidate[]; timeZone: string; recordedBy: string }) {
  const [chosenId, setChosenId] = useState(candidates[0]?.id ?? "");
  const chosen = candidates.find((c) => c.id === chosenId) ?? candidates[0];
  const [picks, setPicks] = useState<Record<string, string>>({});
  if (chosen === undefined) return null;
  const pickOf = (s: ProposalSection) => picks[s.id] ?? s.recommendedOptionId;
  const total = chosen.sections.reduce((sum, s) => sum + (s.options.find((o) => o.id === (s.fixed ? s.options[0]?.id : pickOf(s)))?.priceCents ?? 0), 0);
  return (
    <div className="flex flex-col gap-2.5">
      <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
        <legend className="mb-1.5 p-0 text-[14px]">Which proposal did they agree to?</legend>
        {candidates.map((c) => (
          <label
            key={c.id}
            className={cn(
              "flex min-h-11 items-center gap-2 border px-2.5 text-[14px]",
              c.id === chosen.id ? "border-accent bg-(--cc-raised)" : "border-line text-ink-muted",
            )}
          >
            <input
              type="radio"
              name="inPersonProposal"
              value={c.id}
              checked={c.id === chosen.id}
              onChange={() => {
                setChosenId(c.id);
                setPicks({});
              }}
              className="accent-(--color-accent)"
            />
            Version {c.versionNumber} · sent {formatLeadTime(c.sentAt, timeZone)}
            {candidateNote(c)}
          </label>
        ))}
      </fieldset>
      {chosen.sections
        .filter((s) => !s.fixed)
        .map((s) => (
          <label key={`${chosen.id}-${s.id}`} className="flex flex-col gap-1">
            <span className={KEY}>{s.name}</span>
            <select
              name={`pick:${s.id}`}
              value={pickOf(s)}
              onChange={(e) => {
                setPicks((current) => ({ ...current, [s.id]: e.target.value }));
              }}
              className={cn(fieldClass, "min-h-11")}
            >
              {s.options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} · {formatCents(o.priceCents)}
                </option>
              ))}
            </select>
          </label>
        ))}
      <div className="flex items-baseline justify-between border-t border-line pt-2">
        <span className={KEY}>Agreed total</span>
        <span className="tabular font-hud text-[22px] font-semibold">{formatCents(total)}</span>
      </div>
      <p className="m-0 text-[12px] leading-snug text-ink-muted">
        Recorded as accepted in person by {recordedBy}, with today&apos;s date. No homeowner signature in the app.
      </p>
    </div>
  );
}
