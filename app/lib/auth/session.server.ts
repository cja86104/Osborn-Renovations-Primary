import { data, redirect } from "react-router";
import { areaRedirect } from "~/lib/auth/areas";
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
  const params = new URLSearchParams({ next: `${url.pathname}${url.search}` });
  if (reason !== undefined) params.set("reason", reason);
  return `/auth/sign-in?${params.toString()}`;
}

/** The verified session's sign-in methods (the JWT `amr` claim). */
async function sessionMethods(supabase: AppSupabaseClient): Promise<string[]> {
  const { data, error } = await supabase.auth.getClaims();
  if (error !== null) return [];
  return amrMethods(data?.claims.amr);
}

/** Ends the session on this device only; the person's other devices stay signed in. */
export async function signOutThisDevice(supabase: AppSupabaseClient): Promise<void> {
  await supabase.auth.signOut({ scope: "local" });
}

/**
 * The signed-in visitor with an active profile, or a redirect to sign-in.
 * A signed-in account with no active profile (disabled, or never accepted an invitation) is signed out.
 */
export async function requireUser(request: Request): Promise<RequiredSession> {
  const { supabase, headers } = createSupabaseServerClient(request);
  const { data: auth } = await supabase.auth.getUser();
  if (auth.user === null) {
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
  if (!signInMethodAllowed(profile.role, await sessionMethods(supabase))) {
    // Homeowners and subs sign in with email links only; a password session for them is refused.
    await signOutThisDevice(supabase);
    throw redirect(signInPath(request, "email-link"), { headers });
  }
  return {
    supabase,
    headers,
    user: {
      id: profile.id,
      email: auth.user.email ?? "",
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
