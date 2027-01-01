import { data } from "react-router";
import { requireUser, type RequiredSession } from "~/lib/auth/session.server";

const NO_STORE = "private, no-store";

/** What to log of a failure: its kind, never its words, which can hold what someone wrote. */
function kindOf(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error && typeof error.code === "string") return error.code;
  return error instanceof Error ? error.name : "unknown";
}

/**
 * Answers an open conversation's own requests, which don't go through the router: always JSON and never kept by the
 * browser. Signed out is a 401 rather than a page to sign in on, so the screen can keep what was typed; anything that
 * breaks is a 500 with nothing of it in the answer or the log.
 */
export async function answerInJson<T>(
  request: Request,
  what: string,
  run: (session: RequiredSession) => Promise<{ body: T; status?: number }>,
  signIn: (request: Request) => Promise<RequiredSession> = requireUser,
) {
  const headers = new Headers({ "Cache-Control": NO_STORE });
  try {
    const session = await signIn(request);
    const { body, status = 200 } = await run(session);
    session.headers.set("Cache-Control", NO_STORE);
    return data(body, { status, headers: session.headers });
  } catch (error) {
    if (error instanceof Response) {
      for (const cookie of error.headers.getSetCookie()) headers.append("Set-Cookie", cookie);
      return data({ error: "Sign in again to go on.", signedOut: true }, { status: 401, headers });
    }
    console.error(`${what} failed (${kindOf(error)}).`);
    return data({ error: "That didn't work. Please try again." }, { status: 500, headers });
  }
}
