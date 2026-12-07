import { data, redirect } from "react-router";
import type { AppRole } from "~/lib/auth/roles";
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

function signInPath(request: Request, reason?: "inactive"): string {
  const url = new URL(request.url);
  const params = new URLSearchParams({ next: `${url.pathname}${url.search}` });
  if (reason !== undefined) params.set("reason", reason);
  return `/auth/sign-in?${params.toString()}`;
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
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("id, role, display_name, sub_company_id")
    .eq("id", auth.user.id)
    .maybeSingle();
  if (error !== null) throw error;
  if (profile === null) {
    await supabase.auth.signOut();
    throw redirect(signInPath(request, "inactive"), { headers });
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

/** Like requireUser, but answers 403 when the visitor's role is not in `roles`. */
export async function requireRole(request: Request, roles: readonly AppRole[]): Promise<RequiredSession> {
  const session = await requireUser(request);
  if (!roles.includes(session.user.role)) {
    throw data("You don't have access to this page.", { status: 403, headers: session.headers });
  }
  return session;
}
