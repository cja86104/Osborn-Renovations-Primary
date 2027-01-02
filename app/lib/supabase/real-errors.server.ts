import { PostgrestError } from "@supabase/supabase-js";
import { isReadTimeout } from "~/lib/supabase/read-timeout";

/** What a request ends in: the error is the part that matters here. */
type Answer = { error: unknown };
type Then = (this: unknown, onAnswer?: unknown, onFailure?: unknown) => Promise<Answer>;

const DONE = Symbol.for("osborn.real-database-errors");

const text = (value: unknown): string => (typeof value === "string" ? value : "");

function withRealError(answer: Answer): Answer {
  const { error } = answer;
  // A read that got no answer stays as it is: its words are ours, and the error screen has to recognise it.
  if (typeof error !== "object" || error === null || error instanceof Error || isReadTimeout(error)) return answer;
  const { message, details, hint, code } = error as Record<string, unknown>;
  return { ...answer, error: new PostgrestError({ message: text(message), details: text(details), hint: text(hint), code: text(code) }) };
}

/**
 * Makes the errors a client answers with real Errors, which is what supabase-js's types say they are (2.120 gives a
 * plain object). React Router hides an Error's words from the browser in production but sends any other thrown value
 * as it is, so a page that failed carried Postgres's own text, sometimes with a value from the row.
 *
 * The library has no setting for it, so this wraps the one method every request ends in, once for all clients. If an
 * update moves that method this throws, and tests/unit/database-errors.test.ts says so first.
 */
export function withRealErrors<Client extends { from(table: "jobs"): { select(columns: "id"): object } }>(client: Client): Client {
  // Building a request sends nothing; it is only sent once awaited.
  let holder: object | null = client.from("jobs").select("id");
  while (holder !== null && !Object.hasOwn(holder, "then")) holder = Object.getPrototypeOf(holder) as object | null;
  if (holder === null) throw new Error("supabase-js no longer ends its requests in then()");
  if (Object.hasOwn(holder, DONE)) return client;
  const original = Reflect.get(holder, "then") as Then;
  const then = function (this: unknown, onAnswer?: (answer: Answer) => unknown, onFailure?: (reason: unknown) => unknown) {
    return original.call(this).then(withRealError).then(onAnswer, onFailure);
  };
  Object.defineProperty(holder, "then", { value: then, writable: true, configurable: true });
  Object.defineProperty(holder, DONE, { value: true });
  return client;
}
