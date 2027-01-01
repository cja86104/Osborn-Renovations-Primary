import { Link } from "react-router";
import { cn } from "~/lib/utils";
import type { Tone } from "./tone";

/** One conversation in the lists for crew, trade partners and homeowners (locked mockup Crew). */
export type ConversationCardData = { to: string; title: string; line: string; when: string | null; preview: string | null; unread: boolean };

export function ConversationCard({ card, tone }: { card: ConversationCardData; tone: Tone }) {
  const quiet = tone === "daylight" ? "text-brand-ink/85" : "text-ink-muted";
  return (
    <Link
      to={card.to}
      className={cn(
        "panel-cut flex flex-col gap-1.5 border px-4.5 pt-4 pb-4.5 no-underline",
        tone === "daylight" ? "border-accent/70 bg-brand text-brand-ink [--color-accent:var(--brand-accent-on-primary,#c9c9c9)]" : "border-line-strong bg-surface text-ink",
      )}
    >
      <span className="flex items-baseline justify-between gap-3 pr-2">
        <span className="min-w-0 font-heading text-[23px] leading-[1.15] font-semibold [overflow-wrap:anywhere]">{card.title}</span>
        {card.when !== null && <span className={cn("tabular shrink-0 font-hud text-sm whitespace-nowrap", quiet)}>{card.when}</span>}
      </span>
      <span className={cn("text-[15px]", quiet)}>{card.line}</span>
      {card.preview !== null && <span className={cn("line-clamp-2 text-[17px] leading-[1.4] [overflow-wrap:anywhere]", card.unread && "font-semibold")}>{card.preview}</span>}
      {card.unread && (
        <span className="pt-0.5">
          <span className={cn("hud bg-accent px-1.5 py-1 text-[10px] font-semibold whitespace-nowrap", tone === "daylight" ? "text-brand" : "text-accent-ink")}>New</span>
        </span>
      )}
    </Link>
  );
}
