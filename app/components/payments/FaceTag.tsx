import type { FaceTone } from "~/lib/payments";
import { cn } from "~/lib/utils";

const TONES: Record<FaceTone, string> = {
  act: "bg-accent text-accent-ink",
  alert: "bg-danger text-paper",
  done: "bg-success text-paper",
  // The product's fixed blue status color, as the locked mockups draw Processing.
  moving: "border border-[#6F8FB8] text-[#A9C0DE]",
  quiet: "border border-line-strong text-ink-muted",
};

/** Where an invoice stands, in a word or two, on the portal's screens and the job panel's Payments card. */
export function FaceTag({ tag }: { tag: { label: string; tone: FaceTone } }) {
  return <span className={cn("hud shrink-0 px-1.5 py-0.5 text-[10px] whitespace-nowrap", TONES[tag.tone])}>{tag.label}</span>;
}
