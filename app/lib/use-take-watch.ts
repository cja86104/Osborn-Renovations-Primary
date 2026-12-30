import { useCallback, useEffect, useRef, useState } from "react";
import { takeAnswer, type Signal, type TakeAnswer, type TakeScreen } from "~/lib/quick-jobs";

/** An answer this old is no longer shown as current. */
export const FRESH_MS = 10_000;
/** Between one answer and the next question. */
export const POLL_MS = 3_000;
/** How long an answer may take: with the pause before it, never past FRESH_MS. */
export const WAIT_MS = 7_000;

export function signalOf(last: { answeredAt: number; failed: boolean }, now: number): "current" | "unknown" {
  return last.failed || now - last.answeredAt >= FRESH_MS ? "unknown" : "current";
}

/**
 * Asks the server itself, not through the router: with no signal the router's reload would replace the whole screen
 * with an error page. Null when nothing readable came back in time.
 */
async function ask(jobId: string, init: RequestInit): Promise<TakeAnswer | null> {
  try {
    const response = await fetch(`/api/quick-jobs/${jobId}`, { cache: "no-store", ...init });
    if (response.redirected) {
      // Signed out meanwhile: loading the page again goes to sign in, and back here after.
      window.location.reload();
      return null;
    }
    return takeAnswer(await response.json());
  } catch {
    return null;
  }
}

/**
 * Follows a quick job's payment while its total is unpaid (Phase 5B spec §6): every 3 seconds while the screen is
 * looked at, and at once when it is looked at again or the phone comes back online. The last answer stops counting the
 * moment the screen is put away, so coming back never shows an old one.
 */
export function useTakeWatch(first: TakeScreen) {
  const [screen, setScreen] = useState(first);
  const [signal, setSignal] = useState<Signal>("current");
  const [gone, setGone] = useState(false);
  const checkNow = useRef<() => void>(() => undefined);
  const { jobId, face } = screen;
  const watching = !gone && (face === "code" || face === "paying" || face === "declined");

  const take = useCallback((answer: TakeAnswer) => {
    if (answer.kind === "gone") {
      setGone(true);
      return;
    }
    setScreen((was) => (answer.screen.readAt >= was.readAt ? answer.screen : was));
    setSignal("current");
  }, []);

  useEffect(() => {
    if (!watching) return;
    let timer = 0;
    let stale = 0;
    let open: AbortController | null = null;
    // The page itself was just answered; each answer after that starts its own 10 seconds.
    let last = { answeredAt: 0, failed: false };
    const answered = () => {
      last = { answeredAt: Date.now(), failed: false };
      window.clearTimeout(stale);
      stale = window.setTimeout(() => {
        setSignal(signalOf(last, Date.now()));
      }, FRESH_MS);
    };
    const pause = () => {
      window.clearTimeout(timer);
      open?.abort();
      open = null;
    };
    const check = async () => {
      pause();
      const mine = new AbortController();
      open = mine;
      const limit = window.setTimeout(() => {
        mine.abort();
      }, WAIT_MS);
      const answer = await ask(jobId, { signal: mine.signal });
      window.clearTimeout(limit);
      // A newer question, or nobody looking any more.
      if (open !== mine) return;
      open = null;
      if (answer !== null) {
        answered();
        take(answer);
      } else {
        last = { ...last, failed: true };
        setSignal(signalOf(last, Date.now()));
      }
      timer = window.setTimeout(() => void check(), POLL_MS);
    };
    checkNow.current = () => {
      setSignal("checking");
      void check();
    };
    const looked = () => {
      if (document.visibilityState === "visible") {
        void check();
        return;
      }
      pause();
      window.clearTimeout(stale);
      setSignal("checking");
    };
    const online = () => {
      if (document.visibilityState === "visible") void check();
    };
    // Brought back whole by the browser's back button, still showing what it showed then.
    const shown = (event: PageTransitionEvent) => {
      if (event.persisted) checkNow.current();
    };
    if (document.visibilityState === "visible") {
      answered();
      timer = window.setTimeout(() => void check(), POLL_MS);
    } else {
      // Opened behind another tab: by the time it is looked at, this answer is old.
      setSignal("checking");
    }
    document.addEventListener("visibilitychange", looked);
    window.addEventListener("online", online);
    window.addEventListener("pageshow", shown);
    return () => {
      pause();
      window.clearTimeout(stale);
      document.removeEventListener("visibilitychange", looked);
      window.removeEventListener("online", online);
      window.removeEventListener("pageshow", shown);
    };
  }, [watching, jobId, take]);

  /** Sends a total. Null when no answer came back: it may or may not have been set, and sending it again is safe. */
  const setTotal = useCallback(
    async (input: { cents: number; replaces: string | null }): Promise<TakeAnswer | null> => {
      const answer = await ask(jobId, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), signal: AbortSignal.timeout(20_000) });
      if (answer !== null) take(answer);
      return answer;
    },
    [jobId, take],
  );

  return {
    screen,
    signal,
    gone,
    setTotal,
    check: () => {
      checkNow.current();
    },
  };
}
