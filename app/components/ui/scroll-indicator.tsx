import { type RefObject, useEffect, useState } from "react";
import { scrollThumb } from "~/lib/scroll-thumb";

/**
 * An always-visible scroll bar for a sideways strip. Phones hide their own scroll bar until the strip moves, so
 * nobody knows there is more to the right (9 Dec 2026). Drawn only when the strip overflows; the strip hides its own
 * bar so there is never two.
 */
export function ScrollIndicator({ target }: { target: RefObject<HTMLElement | null> }) {
  const [thumb, setThumb] = useState<{ start: number; size: number } | null>(null);

  useEffect(() => {
    const element = target.current;
    if (element === null) return;
    const update = () => {
      setThumb(scrollThumb({ scrollLeft: element.scrollLeft, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth }));
    };
    update();
    element.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => {
      element.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [target]);

  if (thumb === null) return null;
  return (
    <div data-scroll-indicator aria-hidden="true" className="relative h-1 overflow-hidden rounded-full bg-line">
      <div
        data-scroll-thumb
        className="absolute inset-y-0 rounded-full bg-accent"
        style={{ left: `${String(thumb.start)}%`, width: `${String(thumb.size)}%` }}
      />
    </div>
  );
}
