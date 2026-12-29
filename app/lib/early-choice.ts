import { type ChangeEvent, type RefObject, useEffect, useRef, useState } from "react";

type EarlyChoice = {
  value: string;
  /** Spread onto the `<select>`. */
  select: { ref: RefObject<HTMLSelectElement | null>; defaultValue: string; onChange: (event: ChangeEvent<HTMLSelectElement>) => void };
};

/**
 * A list other fields depend on, on a page that opens with it showing. A choice made before the page runs in the
 * browser raises no change event, and a list React controls would be put back to where it started; so the browser holds
 * the choice, and it is read once the page runs (28 Dec 2026: Role on Invite someone went back to Crew).
 */
export function useEarlyChoice(initial: string): EarlyChoice {
  const ref = useRef<HTMLSelectElement>(null);
  const [value, setValue] = useState(initial);
  useEffect(() => {
    if (ref.current !== null) setValue(ref.current.value);
  }, []);
  return {
    value,
    select: {
      ref,
      defaultValue: initial,
      onChange: (event) => {
        setValue(event.target.value);
      },
    },
  };
}
