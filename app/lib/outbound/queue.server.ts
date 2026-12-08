import { z } from "zod";
import { APP_ROLES, roleLabel } from "~/lib/auth/roles";
import { TOKEN_PATTERN } from "~/lib/auth/tokens.server";
import { safeRedirectPath } from "~/lib/auth/redirects";
import { renderInvitationEmail, renderNotificationEmail, type RenderedEmail } from "~/lib/email/templates";
import type { AppSupabaseClient } from "~/lib/supabase/server.server";
import { MAX_ATTEMPTS, retryDelayMinutes } from "./rules";

export type OutboundEmail = RenderedEmail & { to: string; idempotencyKey: string };

/** Anything that can deliver an email: Resend in production, a recorder in tests. */
export type EmailTransport = { send(message: OutboundEmail): Promise<{ providerId: string }> };

/**
 * The stored invitation payload, written by create_invitation_with_email (0012) from trusted data. It holds the
 * token, never a link: the link is built at send time from this installation's PUBLIC_ORIGIN, so nobody who
 * can invite can point a company email somewhere else. Unknown keys (an old acceptUrl) are dropped.
 */
const invitationPayload = z.object({
  token: z.string().regex(TOKEN_PATTERN),
  role: z.enum(APP_ROLES),
  companyName: z.string().min(1),
  inviterName: z.string().min(1),
  recipientName: z.string().min(1),
  expiresAt: z.iso.datetime(),
  timezone: z.string().min(1),
});
export type InvitationPayload = z.infer<typeof invitationPayload>;

export type EnqueueEmailInput = {
  operationKey: string;
  to: string;
  template: "invitation";
  data: InvitationPayload;
};

/**
 * The stored notification email payload, written by notify() (0015). Like invitations it holds a path, never a
 * URL; the link is built at send time from this installation's origin, and an unsafe path falls back to home.
 */
const notificationPayload = z.object({
  title: z.string().min(1),
  body: z.string().nullable(),
  linkPath: z.string().nullable(),
  companyName: z.string().min(1),
  recipientName: z.string().min(1),
});

const NOTIFICATION_HOME = "/office";

/** The full link for a notification path on this installation (unsafe or missing paths go home). */
export function notificationLink(publicOrigin: string, linkPath: string | null): string {
  return `${new URL(publicOrigin).origin}${safeRedirectPath(linkPath, NOTIFICATION_HOME)}`;
}

/** The invitation page on this installation for a token. */
export function invitationLink(publicOrigin: string, token: string): string {
  const origin = new URL(publicOrigin).origin;
  return `${origin}/invite/${token}`;
}

/** Queues an email once per operation key; a repeat with the same key returns the existing row. */
export async function enqueueEmail(
  admin: AppSupabaseClient,
  input: EnqueueEmailInput,
): Promise<{ id: string; created: boolean }> {
  const payload = invitationPayload.parse(input.data);
  const inserted = await admin
    .from("outbound_operations")
    .upsert(
      { operation_key: input.operationKey, channel: "email", recipient: input.to, template: input.template, payload },
      { onConflict: "operation_key", ignoreDuplicates: true },
    )
    .select("id");
  if (inserted.error !== null) throw inserted.error;
  const created = inserted.data[0];
  if (created !== undefined) return { id: created.id, created: true };
  const existing = await admin.from("outbound_operations").select("id").eq("operation_key", input.operationKey).single();
  if (existing.error !== null) throw existing.error;
  return { id: existing.data.id, created: false };
}

/** Renders a queued email. Links are built here from the sending server's own origin. */
export function renderQueuedEmail(template: string, payload: unknown, publicOrigin: string): RenderedEmail {
  if (template === "notification") {
    const n = notificationPayload.parse(payload);
    return renderNotificationEmail({
      companyName: n.companyName,
      recipientName: n.recipientName,
      title: n.title,
      body: n.body,
      url: notificationLink(publicOrigin, n.linkPath),
    });
  }
  if (template !== "invitation") throw new Error(`Unknown template: ${template}`);
  const parsed = invitationPayload.parse(payload);
  return renderInvitationEmail({
    companyName: parsed.companyName,
    inviterName: parsed.inviterName,
    recipientName: parsed.recipientName,
    roleLabel: roleLabel(parsed.role),
    acceptUrl: invitationLink(publicOrigin, parsed.token),
    expiresAt: new Date(parsed.expiresAt),
    timezone: parsed.timezone,
  });
}

function describeError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return message.slice(0, 500);
}

export type DeliverySummary = { sent: number; failed: number; deferred: number };

/**
 * Leases due operations (optionally only those whose key starts with keyPrefix), sends them with links on
 * `publicOrigin` (this installation's PUBLIC_ORIGIN), and records
 * the outcome. Retries back off 2→60 minutes; after MAX_ATTEMPTS the operation is failed. The payload is
 * erased once an operation is finished either way, and errors never include the message body.
 */
export async function deliverDue(
  admin: AppSupabaseClient,
  opts: { limit: number; leaseSeconds: number; keyPrefix?: string; publicOrigin: string },
  transport: EmailTransport,
): Promise<DeliverySummary> {
  const claimed = await admin.rpc("claim_outbound", {
    p_limit: opts.limit,
    p_lease_seconds: opts.leaseSeconds,
    ...(opts.keyPrefix !== undefined ? { p_key_prefix: opts.keyPrefix } : {}),
  });
  if (claimed.error !== null) throw claimed.error;

  const summary: DeliverySummary = { sent: 0, failed: 0, deferred: 0 };
  for (const op of claimed.data) {
    try {
      const message = renderQueuedEmail(op.template, op.payload, opts.publicOrigin);
      const { providerId } = await transport.send({ ...message, to: op.recipient, idempotencyKey: op.operation_key });
      const done = await admin
        .from("outbound_operations")
        .update({ status: "sent", sent_at: new Date().toISOString(), provider_id: providerId, payload: null, lease_until: null, last_error: null })
        .eq("id", op.id);
      if (done.error !== null) throw done.error;
      summary.sent += 1;
    } catch (err) {
      const finalAttempt = op.attempts >= MAX_ATTEMPTS || err instanceof z.ZodError;
      const update = finalAttempt
        ? { status: "failed", payload: null, lease_until: null, last_error: describeError(err) }
        : {
            status: "pending",
            lease_until: null,
            last_error: describeError(err),
            next_attempt_at: new Date(Date.now() + retryDelayMinutes(op.attempts) * 60_000).toISOString(),
          };
      const recorded = await admin.from("outbound_operations").update(update).eq("id", op.id);
      if (recorded.error !== null) throw recorded.error;
      if (finalAttempt) summary.failed += 1;
      else summary.deferred += 1;
    }
  }
  return summary;
}
