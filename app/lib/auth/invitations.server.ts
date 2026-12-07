import { roleLabel, type AppRole } from "~/lib/auth/roles";
import type { ServerCtx } from "~/lib/auth/session.server";
import { createInvitationToken, INVITATION_TTL_DAYS } from "~/lib/auth/tokens.server";
import { companyDisplayName, getCompanyPublic } from "~/lib/company.server";
import { getServerEnv } from "~/lib/env.server";
import { deliverDue, enqueueEmail } from "~/lib/outbound/queue.server";
import { resendTransportFromEnv } from "~/lib/outbound/resend.server";
import { createSupabaseAdminClient } from "~/lib/supabase/server.server";

export type CreateInvitationInput = {
  email: string;
  displayName: string;
  role: AppRole;
  jobId: string | null;
  subCompanyId: string | null;
};

export class InvitationError extends Error {
  readonly code: string;
  constructor(message: string, code: string) {
    super(message);
    this.name = "InvitationError";
    this.code = code;
  }
}

/** Creates the invitation as the signed-in user (the database enforces who may invite whom) and returns its link. */
export async function createInvitation(
  ctx: ServerCtx,
  input: CreateInvitationInput,
): Promise<{ invitationId: string; acceptUrl: string; expiresAt: Date }> {
  const { token, tokenHash } = createInvitationToken();
  const expiresAt = new Date(Date.now() + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000);
  const { data, error } = await ctx.supabase.rpc("create_invitation", {
    p_email: input.email,
    p_display_name: input.displayName,
    p_role: input.role,
    p_token_hash: tokenHash,
    p_expires_at: expiresAt.toISOString(),
    ...(input.jobId !== null ? { p_job: input.jobId } : {}),
    ...(input.subCompanyId !== null ? { p_sub_company: input.subCompanyId } : {}),
  });
  if (error !== null) throw new InvitationError(error.message, error.code);
  return {
    invitationId: data,
    acceptUrl: `${getServerEnv().PUBLIC_ORIGIN}/invite/${token}`,
    expiresAt,
  };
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
 * Creates the invitation and emails it. The email goes through the durable outbound queue: it is
 * attempted right away, and if that fails the cron worker keeps retrying.
 */
export async function inviteUser(ctx: ServerCtx, input: CreateInvitationInput): Promise<{ invitationId: string }> {
  const company = await getCompanyPublic(ctx.supabase);
  if (company === null) throw new InvitationError("Set up the company before inviting people.", "company_missing");
  const created = await createInvitation(ctx, input);
  const admin = createSupabaseAdminClient();
  const operationKey = `invitation:${created.invitationId}`;
  await enqueueEmail(admin, {
    operationKey,
    to: input.email,
    template: "invitation",
    data: {
      companyName: companyDisplayName(company),
      inviterName: ctx.user.displayName,
      recipientName: input.displayName,
      roleLabel: roleLabel(input.role),
      acceptUrl: created.acceptUrl,
      expiresAt: created.expiresAt,
      timezone: company.timezone,
    },
  });
  await deliverDue(admin, { limit: 1, leaseSeconds: 120, keyPrefix: operationKey }, resendTransportFromEnv());
  return { invitationId: created.invitationId };
}
