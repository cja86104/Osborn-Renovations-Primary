import type { ServerCtx } from "~/lib/auth/session.server";
import { signInAs, type TestIdentity } from "./identities";

/** The ServerCtx a request from this identity would get, backed by their real signed-in client. */
export async function ctxFor(identity: TestIdentity, subCompanyId: string | null = null): Promise<ServerCtx> {
  return {
    supabase: await signInAs(identity),
    user: { id: identity.id, email: identity.email, role: identity.role, displayName: `Test ${identity.role}`, subCompanyId },
  };
}
