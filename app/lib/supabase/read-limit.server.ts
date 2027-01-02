import { READ_FUNCTIONS } from "~/lib/supabase/read-functions";
import { READ_TIMEOUT_MESSAGE } from "~/lib/supabase/read-timeout";

/**
 * How long a read may take before it is given up: the first time, then the second. Osborn Testing's slow answers have
 * taken up to 13 s (28 Dec 2026), so the second wait is longer than that.
 */
export const READ_LIMITS_MS = [10_000, 15_000] as const;

/** Named AbortError so supabase-js reports it at once instead of trying three more times by itself. */
class ReadTimeoutError extends Error {
  override readonly name = "AbortError";
  constructor() {
    super(READ_TIMEOUT_MESSAGE);
    // supabase-js copies the stack into the error the app throws, which reaches the browser.
    this.stack = "";
  }
}

const REST = "/rest/v1/";
const RPC = `${REST}rpc/`;

/** True only for a request that can't change anything: a table read, or a function on the list. */
function isRead(method: string, path: string): boolean {
  if (method === "GET" || method === "HEAD") return path.startsWith(REST);
  return method === "POST" && path.startsWith(RPC) && READ_FUNCTIONS.has(path.slice(RPC.length));
}

/** The whole answer, body included, or null when it didn't all arrive in time. */
async function answerWithin(ms: number, fetchFn: typeof fetch, input: RequestInfo | URL, init: RequestInit): Promise<Response | null> {
  const limit = new AbortController();
  const timer = setTimeout(() => {
    limit.abort();
  }, ms);
  const caller = init.signal ?? null;
  try {
    const response = await fetchFn(input, { ...init, signal: caller === null ? limit.signal : AbortSignal.any([caller, limit.signal]) });
    // Headers can come and the rest never; once it is all here, the caller can read it with no limit on it.
    const body = await response.arrayBuffer();
    return new Response(body.byteLength === 0 ? null : body, { status: response.status, statusText: response.statusText, headers: response.headers });
  } catch (error) {
    if (limit.signal.aborted && caller?.aborted !== true) return null;
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * A fetch for the Supabase clients (Chris, 1 Jan 2027): a read that gets no answer is given up, asked once more, and
 * then ends in an error. Everything else goes through untouched, because what was asked may have happened although its
 * answer never came: saves, signing in and files are never cut short or sent twice.
 */
export function withReadLimit(fetchFn: typeof fetch): typeof fetch {
  return async (input, init) => {
    if (input instanceof Request) return fetchFn(input, init);
    const method = (init?.method ?? "GET").toUpperCase();
    const path = new URL(input).pathname;
    if (!isRead(method, path)) return fetchFn(input, init);
    for (const ms of READ_LIMITS_MS) {
      const answer = await answerWithin(ms, fetchFn, input, init ?? {});
      if (answer !== null) return answer;
      // The path only: what follows it can hold names and emails being looked up.
      console.warn(`Supabase gave no answer to ${method} ${path} in ${String(ms / 1000)} s.`);
    }
    throw new ReadTimeoutError();
  };
}
