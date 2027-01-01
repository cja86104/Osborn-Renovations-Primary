import { createClient } from "@supabase/supabase-js";
import type { Database } from "~/lib/database.types";
import type { AppSupabaseClient } from "~/lib/supabase/server.server";

type Row = Record<string, unknown>;

/** What the fake Supabase holds: rows by table, answers by function name, stored files by "bucket/path". */
export type FakeSupabase = {
  tables: Record<string, Row[]>;
  rpc: Record<string, (args: Row) => unknown>;
  storage: Record<string, Uint8Array>;
  /** Called before each request is answered: throw a PostgresRefusal to have it refused, or change the rows first. */
  before?: (request: { method: string; path: string; body: Row | null }) => void;
};

/** An error as Postgres gives it, from a function or from `before`. */
export class PostgresRefusal extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function matches(row: Row, params: URLSearchParams): boolean {
  for (const [column, condition] of params) {
    if (column === "select") continue;
    const [operator, ...rest] = condition.split(".");
    const value = rest.join(".");
    if (operator === "eq" && String(row[column]) !== value) return false;
    else if (operator === "neq" && String(row[column]) === value) return false;
    else if (operator === "in" && !value.slice(1, -1).split(",").includes(String(row[column]))) return false;
    else if (operator === "is" && value === "null" && (row[column] ?? null) !== null) return false;
    else if (!["eq", "neq", "in"].includes(operator ?? "") && condition !== "is.null") throw new Error(`The fake Supabase doesn't know ${column}=${condition}`);
  }
  return true;
}

/**
 * The real supabase-js client talking to rows in memory, so a unit test runs the module's own queries (filters,
 * chosen columns, read-backs) without a database. Knows only eq, neq, in and "is null" filters, reads, inserts, updates,
 * deletes, functions, and storing, reading and removing files; anything else throws.
 */
export function fakeSupabase(state: FakeSupabase): AppSupabaseClient {
  const answer = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const method = request.method;
    const sent = async (): Promise<unknown> => {
      const text = request.headers.get("Content-Type")?.includes("json") === true ? await request.clone().text() : "";
      return text === "" ? null : JSON.parse(text);
    };
    try {
      state.before?.({ method, path: url.pathname, body: (await sent()) as Row | null });
      return await respond(request, url, method);
    } catch (error) {
      if (!(error instanceof PostgresRefusal)) throw error;
      const storage = url.pathname.startsWith("/storage/");
      return json(storage ? { statusCode: error.code, error: error.code, message: error.message } : { code: error.code, message: error.message, details: null, hint: null }, 400);
    }
  };
  const respond = async (request: Request, url: URL, method: string): Promise<Response> => {
    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      const name = url.pathname.slice("/rest/v1/rpc/".length);
      const run = state.rpc[name];
      if (run === undefined) throw new Error(`The fake Supabase has no function ${name}`);
      return json(run((await request.json()) as Row));
    }
    if (url.pathname.startsWith("/storage/v1/object/") && method === "GET") {
      const bytes = state.storage[decodeURIComponent(url.pathname.slice("/storage/v1/object/".length))];
      if (bytes === undefined) return json({ statusCode: "404", error: "not_found", message: "Object not found" }, 400);
      return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "application/pdf" } });
    }
    if (url.pathname.startsWith("/storage/v1/object/") && method === "POST") {
      // A Buffer is sent as it is; only a Blob goes as a form.
      state.storage[decodeURIComponent(url.pathname.slice("/storage/v1/object/".length))] = new Uint8Array(await request.arrayBuffer());
      return json({ Key: url.pathname, Id: "stored" });
    }
    if (url.pathname.startsWith("/storage/v1/object/") && method === "DELETE") {
      const bucket = url.pathname.slice("/storage/v1/object/".length);
      const { prefixes } = (await request.json()) as { prefixes: string[] };
      const gone = prefixes.filter((path) => `${bucket}/${path}` in state.storage);
      state.storage = Object.fromEntries(Object.entries(state.storage).filter(([key]) => !gone.some((path) => key === `${bucket}/${path}`)));
      return json(gone.map((name) => ({ name })));
    }
    const table = url.pathname.slice("/rest/v1/".length);
    const rows = state.tables[table];
    if (rows === undefined) throw new Error(`The fake Supabase has no table ${table}`);
    if (method === "POST") {
      const row = (await request.json()) as Row;
      rows.push(row);
      return json([row], 201);
    }
    const found = rows.filter((row) => matches(row, url.searchParams));
    if (method === "PATCH") {
      const change = (await request.json()) as Row;
      for (const row of found) Object.assign(row, change);
    } else if (method === "DELETE") {
      state.tables[table] = rows.filter((row) => !found.includes(row));
    } else if (method !== "GET") {
      throw new Error(`The fake Supabase doesn't know ${method}`);
    }
    const columns = (url.searchParams.get("select") ?? "*").split(",");
    const shown = found.map((row) => (columns.includes("*") ? row : Object.fromEntries(columns.map((c) => [c, row[c]]))));
    if (request.headers.get("Accept")?.includes("vnd.pgrst.object") === true) {
      return shown.length === 1 ? json(shown[0]) : json({ code: "PGRST116", message: "Not one row", details: null, hint: null }, 406);
    }
    return json(shown);
  };
  return createClient<Database>("http://supabase.test", "test-key", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: answer },
  });
}
