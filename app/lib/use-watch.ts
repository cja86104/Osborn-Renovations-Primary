import { useEffect, useState } from "react";
import { useRevalidator } from "react-router";

const POLL_MS = 3_000;
const POLLS = 20;

/**
 * Reloads the page's data every 3 seconds for up to a minute after the way back from Stripe, whose message can take a
 * moment. True once the minute has passed.
 */
export function useWatch(active: boolean): boolean {
  const { revalidate } = useRevalidator();
  const [polls, setPolls] = useState(0);
  const over = polls >= POLLS;
  useEffect(() => {
    if (!active || over) return;
    const timer = window.setTimeout(() => {
      setPolls((n) => n + 1);
      void revalidate();
    }, POLL_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [active, over, polls, revalidate]);
  return active && over;
}
