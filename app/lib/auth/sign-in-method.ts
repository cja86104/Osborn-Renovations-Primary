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
 * Supabase amr methods that prove the person opened an email link (Supabase JWT claims reference). Migration
 * 0012's session_method_permitted() uses the same lists; keep them identical.
 */
export const EMAIL_LINK_METHODS = ["otp", "magiclink", "invite", "email/signup"] as const;
/** May accompany an email-link method in the same session, never stand alone. */
const COMPANION_METHODS = ["token_refresh"] as const;

/**
 * Staff may sign in any way. Homeowners and subs sign in only with email links (approved design §6.1): their
 * session must include an email-link method and nothing but email-link methods (and token refresh). A password,
 * an unrecognized method, or no readable method is refused.
 */
export function signInMethodAllowed(role: AppRole, methods: readonly string[]): boolean {
  if ((STAFF_ROLES as readonly AppRole[]).includes(role)) return true;
  const emailLink: readonly string[] = EMAIL_LINK_METHODS;
  const permitted: readonly string[] = [...EMAIL_LINK_METHODS, ...COMPANION_METHODS];
  return methods.some((m) => emailLink.includes(m)) && methods.every((m) => permitted.includes(m));
}
