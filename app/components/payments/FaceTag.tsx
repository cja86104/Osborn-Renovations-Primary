import type { InvoiceFace, FaceTone } from "~/lib/homeowner-payments";
import { cn } from "~/lib/utils";

const TONES: Record<FaceTone, string> = {
  act: "bg-accent text-accent-ink",
  alert: "bg-danger text-paper",
  done: "bg-success text-paper",
  moving: "border border-accent text-accent",
  quiet: "border border-line-strong text-ink-muted",
};

/** Where an invoice stands, in a word or two, on the portal home and the invoice page. */
export function FaceTag({ tag }: { tag: InvoiceFace["tag"] }) {
  return <span className={cn("hud shrink-0 px-1.5 py-0.5 text-[10px] whitespace-nowrap", TONES[tag.tone])}>{tag.label}</span>;
}
