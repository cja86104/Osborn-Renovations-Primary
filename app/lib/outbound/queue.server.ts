import { z } from "zod";
import { renderInvitationEmail, type InvitationEmailData, type RenderedEmail } from "~/lib/email/templates";
import type { AppSupabaseClient } from "~/lib/supabase/server.server";
import { MAX_ATTEMPTS, retryDelayMinutes } from "./rules";

export type OutboundEmail = RenderedEmail & { to: string; idempotencyKey: string };

/** Anything that can deliver an email: Resend in production, a recorder in tests. */
export type EmailTransport = { send(message: OutboundEmail): Promise<{ providerId: string }> };

export type EnqueueEmailInput = {
  operationKey: string;
  to: string;
  template: "invitation";
  data: InvitationEmailData;
};

const invitationPayload = z.object({
  companyName: z.string().min(1),
  inviterName: z.string().min(1),
  recipientName: z.string().min(1),
  roleLabel: z.string().min(1),
  acceptUrl: z.url(),
  expiresAt: z.iso.datetime(),
  timezone: z.string().min(1),
});

/** The stored payload for an invitation email (validated; dates as ISO strings). */
export function invitationEmailPayload(data: InvitationEmailData): z.infer<typeof invitationPayload> {
  return invitationPayload.parse({ ...data, expiresAt: data.expiresAt.toISOString() });
}

/** Queues an email once per operation key; a repeat with the same key returns the existing row. */
export async function enqueueEmail(
  admin: AppSupabaseClient,
  input: EnqueueEmailInput,
): Promise<{ id: string; created: boolean }> {
  const payload = { ...input.data, expiresAt: input.data.expiresAt.toISOString() };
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

function render(template: string, payload: unknown): RenderedEmail {
  if (template !== "invitation") throw new Error(`Unknown template: ${template}`);
  const parsed = invitationPayload.parse(payload);
  return renderInvitationEmail({ ...parsed, expiresAt: new Date(parsed.expiresAt) });
}

function describeError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return message.slice(0, 500);
}

export type DeliverySummary = { sent: number; failed: number; deferred: number };

/**
 * Leases due operations (optionally only those whose key starts with keyPrefix), sends them, and records
 * the outcome. Retries back off 2→60 minutes; after MAX_ATTEMPTS the operation is failed. The payload is
 * erased once an operation is finished either way, and errors never include the message body.
 */
export async function deliverDue(
  admin: AppSupabaseClient,
  opts: { limit: number; leaseSeconds: number; keyPrefix?: string },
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
      const message = render(op.template, op.payload);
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
