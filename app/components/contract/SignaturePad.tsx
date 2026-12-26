import { useRef, type PointerEvent } from "react";
import { Button } from "~/components/ui/button";
import { strokesToPath, type Stroke } from "~/lib/signature-path";

/**
 * Sign with a finger, a pen or a mouse (locked mockup SignPhone). Each stroke's points are kept in the pad's own
 * pixels and drawn back as they come; the parent turns them into path data to send. The page never scrolls under a
 * finger that is signing. Typing a name is the way to sign without a pointer.
 */
export function SignaturePad({ strokes, onChange, disabled }: { strokes: Stroke[]; onChange: (change: (strokes: Stroke[]) => Stroke[]) => void; disabled: boolean }) {
  // The pointer that is drawing: a second finger or a resting palm adds nothing.
  const pointer = useRef<number | null>(null);

  function pointsOf(event: PointerEvent<HTMLDivElement>): Stroke {
    const box = event.currentTarget.getBoundingClientRect();
    // Browsers join several positions into one event; without them a quick signature turns into straight lines.
    const events = event.nativeEvent.getCoalescedEvents();
    return (events.length > 0 ? events : [event.nativeEvent]).map((e) => ({
      x: Math.min(Math.max(e.clientX - box.left, 0), box.width),
      y: Math.min(Math.max(e.clientY - box.top, 0), box.height),
    }));
  }
  function stop(event: PointerEvent<HTMLDivElement>) {
    if (pointer.current === event.pointerId) pointer.current = null;
  }

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs text-ink-muted">Sign with your finger or mouse in the box</span>
      <div
        role="img"
        aria-label={strokes.length === 0 ? "Signature box, empty" : "Your drawn signature"}
        data-signature-pad
        className="relative h-36 touch-none border border-line-strong bg-[#f7f2ea] select-none"
        onPointerDown={(event) => {
          if (disabled || pointer.current !== null || event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          pointer.current = event.pointerId;
          const start = pointsOf(event).slice(-1);
          onChange((all) => [...all, start]);
        }}
        onPointerMove={(event) => {
          if (pointer.current !== event.pointerId) return;
          const points = pointsOf(event);
          onChange((all) => [...all.slice(0, -1), [...(all.at(-1) ?? []), ...points]]);
        }}
        onPointerUp={stop}
        onPointerCancel={stop}
      >
        <span className="absolute inset-x-6 bottom-7 border-b border-[#b9ae96]" aria-hidden="true" />
        <svg className="absolute inset-0 size-full" aria-hidden="true">
          <path d={strokesToPath(strokes)} fill="none" stroke="#14213a" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      <Button
        variant="secondary"
        className="min-h-11 self-start"
        disabled={disabled || strokes.length === 0}
        onClick={() => {
          pointer.current = null;
          onChange(() => []);
        }}
      >
        Clear
      </Button>
    </div>
  );
}
