const HINT =
  "It must be the Postgres connection string (postgresql://...), not the https API URL. " +
  "In the Supabase dashboard open the project, click Connect, and copy the Session pooler string, " +
  "putting your database password in place of [YOUR-PASSWORD].";

/** Throws unless value is a postgres:// or postgresql:// URL that includes a password. */
export function assertDatabaseUrl(value: string, label: string): void {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error(`${label} is not a valid URL. ${HINT}`);
  }
  if (url.protocol !== "postgresql:" && url.protocol !== "postgres:") {
    throw new Error(`${label} starts with ${url.protocol}// . ${HINT}`);
  }
  if (url.password === "") {
    throw new Error(`${label} has no password in it. ${HINT}`);
  }
}
