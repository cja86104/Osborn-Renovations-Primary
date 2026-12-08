import { type AppRole, STAFF_ROLES } from "./roles";

/** The authentication methods in a session's `amr` claim (Supabase sends strings or {method, timestamp} entries). */
export function amrMethods(amr: unknown): string[] {
  if (!Array.isArray(amr)) return [];
  const entries: unknown[] = amr;
  const methods: string[] = [];
  for (const entry of entries) {
    if (typeof entry === "string") methods.push(entry);
    else if (typeof entry === "object" && entry !== null && "method" in entry && typeof entry.method === "string") {
      methods.push(entry.method);
    }
  }
  return methods;
}

/**
 * Staff may sign in any way. Homeowners and subs sign in only with email links (approved design §6.1),
 * so a session they obtained with a password — or one whose method can't be read — is refused.
 */
export function signInMethodAllowed(role: AppRole, methods: readonly string[]): boolean {
  if ((STAFF_ROLES as readonly AppRole[]).includes(role)) return true;
  return methods.length > 0 && !methods.includes("password");
}
