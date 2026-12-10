import { data, redirect } from "react-router";
import { areaRedirect } from "~/lib/auth/areas";
import { signInPathFor } from "~/lib/auth/landing";
import type { AppRole } from "~/lib/auth/roles";
import { amrMethods, signInMethodAllowed } from "~/lib/auth/sign-in-method";
import { createSupabaseServerClient, type AppSupabaseClient } from "~/lib/supabase/server.server";

export type SessionUser = {
  id: string;
  email: string;
  role: AppRole;
  displayName: string;
  subCompanyId: string | null;
};

/** What server code receives once the visitor is known: their own RLS-bound client and identity. */
export type ServerCtx = { supabase: AppSupabaseClient; user: SessionUser };

export type RequiredSession = ServerCtx & { headers: Headers };

function signInPath(request: Request, reason?: "inactive" | "email-link"): string {
  const url = new URL(request.url);
  return signInPathFor(url.pathname.replace(/\.data$/, ""), url.search, reason);
}

/** Ends the session on this device only; the person's other devices stay signed in. */
export async function signOutThisDevice(supabase: AppSupabaseClient): Promise<void> {
  await supabase.auth.signOut({ scope: "local" });
}

/**
 * One sign-in check per request. Every screen layer's loader (area shell, screen, panel) calls requireUser with the
 * same request; they share this check instead of each making its own round trips to Supabase (10 Dec 2026: phone
 * lag). It also means an expiring session is refreshed once per request, not once per layer.
 */
const sessionsByRequest = new WeakMap<Request, Promise<RequiredSession>>();

/**
 * The signed-in visitor with an active profile, or a redirect to sign-in.
 * A signed-in account with no active profile (disabled, or never accepted an invitation) is signed out.
 */
export function requireUser(request: Request): Promise<RequiredSession> {
  const existing = sessionsByRequest.get(request);
  if (existing !== undefined) return existing;
  const session = loadSession(request);
  sessionsByRequest.set(request, session);
  return session;
}

async function loadSession(request: Request): Promise<RequiredSession> {
  const { supabase, headers } = createSupabaseServerClient(request);
  // getClaims verifies the access token (locally when the project signs with asymmetric keys) and refreshes an
  // expired one. Whether the person may still use the app is decided by my_account() and by Postgres itself.
  const { data: verified, error: claimsError } = await supabase.auth.getClaims();
  const claims = claimsError === null ? (verified?.claims ?? null) : null;
  if (claims === null) {
    throw redirect(signInPath(request), { headers });
  }
  // Read through my_account(): the profiles policy hides the row from a session the database refuses
  // (a homeowner's password session), and that must not look like a disabled account.
  const { data: accounts, error } = await supabase.rpc("my_account");
  if (error !== null) throw error;
  // A person whose trade partner company was removed (0013) is treated like a disabled account.
  const profile = accounts.find((a) => a.status === "active" && !a.sub_company_removed) ?? null;
  if (profile === null) {
    // No active profile (disabled, company removed, or never accepted an invitation): end every session.
    await supabase.auth.signOut({ scope: "global" });
    throw redirect(signInPath(request, "inactive"), { headers });
  }
  if (!signInMethodAllowed(profile.role, amrMethods(claims.amr))) {
    // Homeowners and subs sign in with email links only; a password session for them is refused.
    await signOutThisDevice(supabase);
    throw redirect(signInPath(request, "email-link"), { headers });
  }
  return {
    supabase,
    headers,
    user: {
      id: profile.id,
      email: typeof claims.email === "string" ? claims.email : "",
      role: profile.role,
      displayName: profile.display_name,
      subCompanyId: profile.sub_company_id,
    },
  };
}

/**
 * Like requireUser, but for a visitor whose role is not in `roles`: someone from another area is sent to the same
 * page in their own area or their home (the area layout does the same, and this loader runs alongside it); a role
 * of this area without the right (office on an owner-only page) gets 403.
 */
export async function requireRole(request: Request, roles: readonly AppRole[]): Promise<RequiredSession> {
  const session = await requireUser(request);
  if (!roles.includes(session.user.role)) {
    const elsewhere = areaRedirect(session.user.role, new URL(request.url).pathname.replace(/\.data$/, ""));
    if (elsewhere !== null) throw redirect(elsewhere, { headers: session.headers });
    throw data("You don't have access to this page.", { status: 403, headers: session.headers });
  }
  return session;
}
