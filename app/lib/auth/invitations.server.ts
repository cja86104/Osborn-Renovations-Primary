import type { AppRole } from "~/lib/auth/roles";
import type { ServerCtx } from "~/lib/auth/session.server";
import { createInvitationToken, INVITATION_TTL_DAYS } from "~/lib/auth/tokens.server";
import { getCompanyPublic } from "~/lib/company.server";
import { getServerEnv } from "~/lib/env.server";
import type { Pay } from "~/lib/staff-pay";
import { deliverDue } from "~/lib/outbound/queue.server";
import { resendTransportFromEnv } from "~/lib/outbound/resend.server";
import { createSupabaseAdminClient } from "~/lib/supabase/server.server";

export type CreateInvitationInput = {
  email: string;
  displayName: string;
  role: AppRole;
  jobId: string | null;
  subCompanyId: string | null;
  /** Owner inviting a staff role only (0037); null for everyone else. */
  pay: Pay | null;
};

export class InvitationError extends Error {
  readonly code: string;
  constructor(message: string, code: string) {
    super(message);
    this.name = "InvitationError";
    this.code = code;
  }
}

export type OpenInvitation = { email: string; displayName: string; role: AppRole };

/** Looks up an invitation by token hash. Returns null unless it is unused, unrevoked and unexpired. */
export async function findOpenInvitation(tokenHash: string): Promise<OpenInvitation | null> {
  const { data, error } = await createSupabaseAdminClient()
    .from("invitations")
    .select("email, display_name, intended_role, expires_at, redeemed_at, revoked_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();
  if (error !== null) throw error;
  if (data === null || data.redeemed_at !== null || data.revoked_at !== null) return null;
  if (new Date(data.expires_at).getTime() <= Date.now()) return null;
  return { email: data.email, displayName: data.display_name, role: data.intended_role };
}

/**
 * Creates the invitation and queues its email in one database transaction (the database enforces who may
 * invite whom, and replaces any open invitation for the same person and job). The database builds the email
 * from the company, the inviter's profile and the token (0012); the link is built from this installation's
 * PUBLIC_ORIGIN when it is sent. If queuing the email fails, nothing changes. Delivery is then attempted right
 * away; if that fails the cron worker keeps retrying.
 */
export async function inviteUser(ctx: ServerCtx, input: CreateInvitationInput): Promise<{ invitationId: string }> {
  const company = await getCompanyPublic(ctx.supabase);
  if (company === null) throw new InvitationError("Set up the company before inviting people.", "company_missing");
  const { token } = createInvitationToken();
  const expiresAt = new Date(Date.now() + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000);
  // With pay, invite_staff_with_pay (0037) makes the same invitation and keeps the pay apart from it, owner only.
  const { data: invitationId, error } =
    input.pay === null
      ? await ctx.supabase.rpc("create_invitation_with_email", {
          p_email: input.email,
          p_display_name: input.displayName,
          p_role: input.role,
          p_token: token,
          p_expires_at: expiresAt.toISOString(),
          ...(input.jobId !== null ? { p_job: input.jobId } : {}),
          ...(input.subCompanyId !== null ? { p_sub_company: input.subCompanyId } : {}),
        })
      : await ctx.supabase.rpc("invite_staff_with_pay", {
          p_email: input.email,
          p_display_name: input.displayName,
          p_role: input.role,
          p_token: token,
          p_expires_at: expiresAt.toISOString(),
          ...(input.jobId !== null ? { p_job: input.jobId } : {}),
          p_pay_type: input.pay.type,
          p_amount_cents: input.pay.cents,
        });
  if (error !== null) {
    // Only these carry words written to be shown; anything else is Postgres talking, and never reaches the form.
    if (error.code === "42501" || error.code === "22023" || error.code === "P0002") throw new InvitationError(error.message, error.code);
    throw error;
  }
  const operationKey = `invitation:${invitationId}`;
  await deliverDue(
    createSupabaseAdminClient(),
    { limit: 1, leaseSeconds: 120, keyPrefix: operationKey, publicOrigin: getServerEnv().PUBLIC_ORIGIN },
    resendTransportFromEnv(),
  );
  return { invitationId };
}
