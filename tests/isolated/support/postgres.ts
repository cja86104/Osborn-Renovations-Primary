// A throwaway Postgres for tests that must not share state with anyone: it starts on a free local port with
// an empty temporary data directory, gets this repo's migrations (with minimal stand-ins for Supabase's auth
// and storage schemas), and is deleted again on stop(). Osborn Testing is never touched.
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import EmbeddedPostgres from "embedded-postgres";
import type { Client } from "pg";

/** Stand-ins for what Supabase provides before our migrations run: its roles, auth.uid()/auth.jwt(), storage. */
const SUPABASE_STANDINS = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant usage on schema public to anon, authenticated, service_role;
create schema auth;
grant usage on schema auth to anon, authenticated, service_role;
create table auth.users (
  id uuid primary key, email text, encrypted_password varchar(255), created_at timestamptz not null default now(),
  last_sign_in_at timestamptz
);
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid
$$;
grant execute on function auth.jwt(), auth.uid() to anon, authenticated, service_role;
create schema storage;
grant usage on schema storage to anon, authenticated, service_role;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id), name text,
  owner uuid, created_at timestamptz default now(), unique (bucket_id, name)
);
alter table storage.objects enable row level security;
`;

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() => {
        if (address === null || typeof address === "string") reject(new Error("No free port"));
        else resolve(address.port);
      });
    });
  });
}

export type IsolatedDatabase = {
  /** A superuser connection, for fixtures and checks only (bypasses row-level security). */
  admin: Client;
  /** A new connection acting as a signed-in user, the way Supabase's API runs a request. */
  connectAs(userId: string, amr?: unknown[]): Promise<Client>;
  stop(): Promise<void>;
};

/** Starts a private Postgres with migrations applied up to and including `upTo` (default: all). */
export async function startIsolatedDatabase(upTo?: string): Promise<IsolatedDatabase> {
  const dir = await mkdtemp(join(tmpdir(), "osborn-pg-"));
  // Postgres's own output, kept so a failed start explains itself instead of failing silently.
  const log: string[] = [];
  const keep = (entry: unknown) => {
    log.push(entry instanceof Error ? entry.message : String(entry));
  };
  const pg = new EmbeddedPostgres({
    databaseDir: join(dir, "data"),
    port: await freePort(),
    // Each signed-in person keeps a connection; the payment tests have more than the usual 100.
    postgresFlags: ["-c", "max_connections=300"],
    user: "postgres",
    password: randomBytes(16).toString("hex"),
    persistent: false,
    // UTF-8 like Supabase. Without it, initdb on Windows picks the Windows code page, which cannot hold
    // characters our migrations use (─, ·, …) and every migration fails.
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: keep,
    onError: keep,
  });
  const clients: Client[] = [];
  const stop = async () => {
    await Promise.allSettled(clients.map((c) => c.end()));
    await pg.stop();
    await rm(dir, { recursive: true, force: true });
  };
  try {
    await pg.initialise();
    await pg.start();
    const admin = pg.getPgClient();
    await admin.connect();
    clients.push(admin);
    await admin.query(SUPABASE_STANDINS);
    const migrations = join(process.cwd(), "supabase", "migrations");
    const files = (await readdir(migrations)).filter((f) => f.endsWith(".sql")).sort();
    for (const file of files) {
      if (upTo !== undefined && file.slice(0, 4) > upTo) break;
      try {
        await admin.query(await readFile(join(migrations, file), "utf8"));
      } catch (error) {
        throw new Error(`${file}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
      }
    }
    return {
      admin,
      async connectAs(userId, amr = [{ method: "password", timestamp: 1 }]) {
        const client = pg.getPgClient();
        await client.connect();
        clients.push(client);
        await client.query("select set_config('request.jwt.claims', $1, false)", [
          JSON.stringify({ sub: userId, role: "authenticated", amr }),
        ]);
        await client.query("set role authenticated");
        return client;
      },
      stop,
    };
  } catch (error) {
    await stop().catch(() => undefined);
    const detail = log.slice(-20).join("\n");
    throw new Error(
      `The throwaway test Postgres could not be prepared: ${error instanceof Error ? error.message : String(error)}` +
        (detail === "" ? "" : `\nPostgres said:\n${detail}`),
      { cause: error },
    );
  }
}
