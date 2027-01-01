import { z } from "zod";
import { APP_ROLES, roleLabel } from "~/lib/auth/roles";
import { TOKEN_PATTERN } from "~/lib/auth/tokens.server";
import { safeRedirectPath } from "~/lib/auth/redirects";
import {
  renderContractExecutedEmail,
  renderContractSigningEmail,
  renderInvitationEmail,
  renderInvoiceEmail,
  renderPaymentFailedEmail,
  renderPaymentReceivedEmail,
  renderMessageAlertEmail,
  renderRefundEmail,
  renderNotificationEmail,
  renderProposalEmail,
  renderProposalNudgeEmail,
  renderVisitConfirmationEmail,
  renderVisitReminderEmail,
  type RenderedEmail,
} from "~/lib/email/templates";
import type { AppSupabaseClient } from "~/lib/supabase/server.server";
import { loadExecutedCopy, recordDelivery, UnsendableError } from "./document-delivery.server";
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

const NOTIFICATION_HOME = "/";

/** Homeowner messages queued by 0027 from trusted data; they carry no link at all. */
const homeownerBase = {
  companyName: z.string().min(1),
  companyPhone: z.string().nullable(),
  customerName: z.string().min(1),
  timezone: z.string().min(1),
};
const visitPayload = z.object({ ...homeownerBase, startsAt: z.iso.datetime(), addressLine: z.string() });
const proposalNudgePayload = z.object({ ...homeownerBase, jobLine: z.string().min(1) });
/** The proposal email (0038): the proposal's key, never a link; the link is built at send time. */
const proposalPayload = z.object({
  key: z.string().regex(/^[0-9a-f]{64}$/),
  companyName: z.string().min(1),
  customerName: z.string().min(1),
  title: z.string().min(1),
  expiresOn: z.iso.date(),
});
/** The signing email (0044): the signer's key, never a link. */
const contractSigningPayload = z.object({
  key: z.string().regex(/^[0-9a-f]{64}$/),
  companyName: z.string().min(1),
  signerName: z.string().min(1),
  title: z.string().min(1),
});
/**
 * The executed contract email (0044) names its delivery; the file, its fingerprint, the signer and the contract are
 * read from the database at send time. The stored path is ignored: the link goes to the contract itself.
 */
const contractExecutedPayload = z.object({ delivery: z.uuid(), companyName: z.string().min(1), title: z.string().min(1) });

/** The invoice email (0049): the invoice's id, never a link. */
const invoicePayload = z.object({
  invoice: z.uuid(),
  number: z.int().positive(),
  name: z.string().min(1),
  amountCents: z.int().positive(),
  dueOn: z.iso.date(),
  signerName: z.string().min(1),
  jobName: z.string().min(1),
  companyName: z.string().min(1),
});

/** A receipt or a failed payment (0050): ids and amounts, never a link, a fee or anything of Stripe's. */
const paymentPayload = z.object({
  invoice: z.uuid(),
  number: z.int().positive(),
  name: z.string().min(1),
  method: z.enum(["bank", "card", "check", "cash", "other"]),
  amountCents: z.int().positive(),
  balanceCents: z.int().nonnegative(),
  signerName: z.string().min(1),
  jobName: z.string().min(1),
  companyName: z.string().min(1),
});
const refundPayload = paymentPayload.omit({ balanceCents: true });
const receiptPayload = paymentPayload.extend({ receivedOn: z.iso.date() });

/** An alert about messages (0058): who and how many, a path, and never the words. Strict, so a field that held them is refused. */
const messageAlertPayload = z.strictObject({
  companyName: z.string().min(1),
  recipientName: z.string().min(1),
  author: z.string().nullable(),
  jobName: z.string().nullable(),
  count: z.int().positive(),
  since: z.iso.datetime({ offset: true }),
  timezone: z.string().min(1),
  linkPath: z.string(),
});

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

/**
 * The key of a quick job's pay page for a receipt or refund email, null for a contract's invoice and any other email.
 * Read from the invoice when the email is sent: whoever holds the key can open the page, so it is never queued.
 */
export async function payKeyFor(admin: AppSupabaseClient, template: string, payload: unknown): Promise<string | null> {
  if (template !== "payment_received" && template !== "refund") return null;
  const { invoice } = z.object({ invoice: z.uuid() }).parse(payload);
  const { data, error } = await admin.from("invoices").select("link_key").eq("id", invoice).maybeSingle();
  if (error !== null) throw new Error(`read an invoice's link: ${error.message}`);
  return data?.link_key ?? null;
}

/** Renders a queued email. Links are built here from the sending server's own origin; `payKey` is payKeyFor's answer. */
export function renderQueuedEmail(template: string, payload: unknown, publicOrigin: string, payKey: string | null = null): RenderedEmail {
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
  if (template === "message_alert") {
    const { since, linkPath, ...a } = messageAlertPayload.parse(payload);
    return renderMessageAlertEmail({ ...a, since: new Date(since), url: notificationLink(publicOrigin, linkPath) });
  }
  if (template === "visit_confirmation") return renderVisitConfirmationEmail(visitPayload.parse(payload));
  if (template === "visit_reminder") return renderVisitReminderEmail(visitPayload.parse(payload));
  if (template === "proposal_nudge") return renderProposalNudgeEmail(proposalNudgePayload.parse(payload));
  if (template === "proposal") {
    const pr = proposalPayload.parse(payload);
    return renderProposalEmail({
      companyName: pr.companyName,
      customerName: pr.customerName,
      title: pr.title,
      expiresOn: pr.expiresOn,
      url: `${new URL(publicOrigin).origin}/proposal/${pr.key}`,
    });
  }
  if (template === "contract_signing") return renderContractSigningEmail(contractSigningPayload.parse(payload), publicOrigin);
  if (template === "invoice") {
    const { invoice, ...i } = invoicePayload.parse(payload);
    return renderInvoiceEmail({ ...i, invoiceId: invoice }, publicOrigin);
  }
  if (template === "payment_received") {
    const { invoice, ...p } = receiptPayload.parse(payload);
    return renderPaymentReceivedEmail({ ...p, invoiceId: invoice, payKey }, publicOrigin);
  }
  if (template === "payment_failed") {
    const { invoice, ...p } = paymentPayload.parse(payload);
    return renderPaymentFailedEmail({ ...p, invoiceId: invoice, payKey: null }, publicOrigin);
  }
  if (template === "refund") {
    const { invoice, ...p } = refundPayload.parse(payload);
    return renderRefundEmail({ ...p, invoiceId: invoice, payKey }, publicOrigin);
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

/** The executed contract email with its PDF attached; the file's name keeps only characters every system accepts. */
async function renderExecutedContract(admin: AppSupabaseClient, payload: unknown, publicOrigin: string): Promise<RenderedEmail> {
  const p = contractExecutedPayload.parse(payload);
  const copy = await loadExecutedCopy(admin, p.delivery);
  const title = p.title.replace(/[^\p{L}\p{N} ._-]+/gu, " ").replace(/ +/g, " ").trim();
  return renderContractExecutedEmail(
    { companyName: p.companyName, signerName: copy.signerName, title: p.title, contractId: copy.contractId },
    publicOrigin,
    { filename: title === "" ? "Signed contract.pdf" : `Signed contract - ${title}.pdf`, content: copy.content },
  );
}

function describeError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  return message.slice(0, 500);
}

/** `missing`: the row was gone when its result was written back (deep review: every update is read back). */
export type DeliverySummary = { sent: number; failed: number; deferred: number; withdrawn: number; missing: number };

/** Homeowner messages (0027, 0038, 0044, 0049–0051): checked again just before sending, since their reason can go away. */
export const HOMEOWNER_TEMPLATES: readonly string[] = ["visit_confirmation", "visit_reminder", "proposal_nudge", "proposal", "contract_signing", "contract_executed", "invoice", "payment_received", "payment_failed", "refund"];

/** Whether an email's reason still stands, for the templates whose reason can go away; true for the rest. */
async function stillDue(admin: AppSupabaseClient, template: string, key: string): Promise<boolean> {
  const check = HOMEOWNER_TEMPLATES.includes(template) ? "homeowner_message_still_due" : template === "message_alert" ? "message_alert_still_due" : null;
  if (check === null) return true;
  const { data, error } = await admin.rpc(check, { p_key: key });
  if (error !== null) throw error;
  return data;
}

/**
 * Leases due operations (optionally only those whose key starts with keyPrefix), sends them with links on
 * `publicOrigin` (this installation's PUBLIC_ORIGIN), and records
 * the outcome. Retries back off 2→60 minutes; after MAX_ATTEMPTS the operation is failed. The payload is
 * erased once an operation is finished either way, and errors never include the message body. An executed contract's
 * delivery record (document_deliveries) follows each try; a file that can't be the one signed fails at once.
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

  const summary: DeliverySummary = { sent: 0, failed: 0, deferred: 0, withdrawn: 0, missing: 0 };
  /** True when the update changed the row; a row that is gone is logged and counted, never retried. */
  const recorded = (op: { id: string; operation_key: string }, rows: readonly unknown[], what: string): boolean => {
    if (rows.length === 1) return true;
    console.error(`Outbound ${op.operation_key}: the row was gone when it was marked ${what}.`);
    summary.missing += 1;
    return false;
  };
  for (const op of claimed.data) {
    const executed = op.template === "contract_executed" ? contractExecutedPayload.safeParse(op.payload) : null;
    const deliveryId = executed?.success === true ? executed.data.delivery : null;
    try {
      // Switched off, visit cancelled or moved, lead lost, the day passed (final review #2), or a message read: never sent.
      if (!(await stillDue(admin, op.template, op.operation_key))) {
        const withdrawn = await admin
          .from("outbound_operations")
          .update({ status: "failed", payload: null, lease_until: null, last_error: "Withdrawn: no longer due" })
          .eq("id", op.id)
          .select("id");
        if (withdrawn.error !== null) throw withdrawn.error;
        if (recorded(op, withdrawn.data, "withdrawn")) summary.withdrawn += 1;
        continue;
      }
      const message =
        op.template === "contract_executed"
          ? await renderExecutedContract(admin, op.payload, opts.publicOrigin)
          : renderQueuedEmail(op.template, op.payload, opts.publicOrigin, await payKeyFor(admin, op.template, op.payload));
      const { providerId } = await transport.send({ ...message, to: op.recipient, idempotencyKey: op.operation_key });
      // The delivery first: if the queue row then can't be written, the retry is withdrawn instead of sent again.
      let delivered = true;
      if (deliveryId !== null) {
        delivered = await recordDelivery(admin, deliveryId, { result: "sent" });
        if (!delivered) console.error(`Delivery ${deliveryId}: the row was gone when it was marked sent.`);
      }
      const done = await admin
        .from("outbound_operations")
        .update({ status: "sent", sent_at: new Date().toISOString(), provider_id: providerId, payload: null, lease_until: null, last_error: null })
        .eq("id", op.id)
        .select("id");
      if (done.error !== null) throw done.error;
      if (recorded(op, done.data, "sent")) {
        if (delivered) summary.sent += 1;
        else summary.missing += 1;
      }
    } catch (err) {
      const finalAttempt = op.attempts >= MAX_ATTEMPTS || err instanceof z.ZodError || err instanceof UnsendableError;
      if (deliveryId !== null) {
        await recordDelivery(admin, deliveryId, { result: finalAttempt ? "failed" : "retry", error: describeError(err) });
      }
      const update = finalAttempt
        ? { status: "failed", payload: null, lease_until: null, last_error: describeError(err) }
        : {
            status: "pending",
            lease_until: null,
            last_error: describeError(err),
            next_attempt_at: new Date(Date.now() + retryDelayMinutes(op.attempts) * 60_000).toISOString(),
          };
      const retry = await admin.from("outbound_operations").update(update).eq("id", op.id).select("id");
      if (retry.error !== null) throw retry.error;
      if (!recorded(op, retry.data, finalAttempt ? "failed" : "for retry")) continue;
      if (finalAttempt) summary.failed += 1;
      else summary.deferred += 1;
    }
  }
  return summary;
}
