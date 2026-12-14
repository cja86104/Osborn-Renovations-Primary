import { useEffect, useId, useRef, useState } from "react";

/**
 * A job's work details or crew notes on a card (spec 2026-12-13): a small heading, the text with its line breaks,
 * folded to four lines with Show all / Show less when it is longer. Colours come from the card it sits in.
 * The button appears only once the browser has measured that the text is cut off.
 */
export function JobTextBlock({ label, text }: { label: string; text: string }) {
  const [open, setOpen] = useState(false);
  const [cutOff, setCutOff] = useState(false);
  const body = useRef<HTMLParagraphElement>(null);
  const bodyId = useId();

  useEffect(() => {
    const element = body.current;
    if (element === null || open) return;
    const measure = () => {
      setCutOff(element.scrollHeight > element.clientHeight + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [open, text]);

  return (
    <div className="flex flex-col gap-1">
      <h3 className="m-0 text-[13px] font-semibold tracking-wide uppercase opacity-80">{label}</h3>
      <p
        ref={body}
        id={bodyId}
        className={open ? "m-0 whitespace-pre-line [overflow-wrap:anywhere]" : "m-0 line-clamp-4 whitespace-pre-line [overflow-wrap:anywhere]"}
      >
        {text}
      </p>
      {(cutOff || open) && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => {
            setOpen((value) => !value);
          }}
          className="inline-flex min-h-12 cursor-pointer items-center self-start font-semibold underline decoration-accent underline-offset-4"
        >
          {open ? "Show less" : "Show all"}
        </button>
      )}
    </div>
  );
}
