import { data } from "react-router";
import { executeWaitingContracts, sweepUnsentContractPdfs } from "~/lib/contracts.server";
import { getServerEnv } from "~/lib/env.server";
import { sweepAbandonedLeadUploads } from "~/lib/files/direct-upload.server";
import { sweepUnsentMessageFiles } from "~/lib/files/message-upload.server";
import { raiseDueInvoices, raiseOverdueInvoices, sendWaitingInvoices, sweepUnsentInvoicePdfs } from "~/lib/invoices.server";
import { sweepUnsentProposals } from "~/lib/proposals.server";
import { deliverDue } from "~/lib/outbound/queue.server";
import { resendTransportFromEnv } from "~/lib/outbound/resend.server";
import { isCronAuthorized } from "~/lib/outbound/rules";
import { checkPayments } from "~/lib/stripe/payments.server";
import { createSupabaseAdminClient } from "~/lib/supabase/server.server";
import type { Route } from "./+types/api.cron.outbound";

/** Runs one step of the cron: a failure is logged and reported in the answer, never thrown. */
async function step<T>(what: string, run: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await run();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`${what} failed:`, message);
    return { error: message };
  }
}

/**
 * Vercel Cron (every 5 minutes): raises lead reminders and queues due homeowner messages (0027), removes lead photo
 * uploads abandoned for more than a day (deep review), message files never sent in a day (0056), proposal and contract PDFs that never went out and pay left on
 * expired invitations (0037), finishes contracts whose last signature is in (0044), asks Stripe about payments past
 * their time (0050), makes the invoices that are due, sends the automatic ones and reports the overdue ones (0049), queues alerts about messages nobody has read (0058), then sends queued email. Requires Authorization: Bearer
 * CRON_SECRET. A failed sweep is reported and never holds up delivery.
 */
export async function loader({ request }: Route.LoaderArgs) {
  const env = getServerEnv();
  if (!isCronAuthorized(request.headers.get("Authorization"), env.CRON_SECRET)) {
    return data({ error: "Unauthorized" }, { status: 401 });
  }
  const admin = createSupabaseAdminClient();
  const sweep = await admin.rpc("raise_lead_reminders", {});
  if (sweep.error !== null) console.error("Lead reminder sweep failed:", sweep.error.message);
  let uploads: { removed: number } | { error: string };
  try {
    uploads = { removed: await sweepAbandonedLeadUploads(admin, new Date()) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Abandoned upload sweep failed:", message);
    uploads = { error: message };
  }
  let unsentProposals: { removed: number } | { error: string };
  try {
    unsentProposals = { removed: await sweepUnsentProposals(admin) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Unsent proposal sweep failed:", message);
    unsentProposals = { error: message };
  }
  const expiredPay = await admin.rpc("sweep_expired_invitation_pay");
  if (expiredPay.error !== null) console.error("Expired invitation pay sweep failed:", expiredPay.error.message);
  let contracts: { executed: number; failed: number } | { error: string };
  try {
    contracts = await executeWaitingContracts(admin);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Finishing signed contracts failed:", message);
    contracts = { error: message };
  }
  let unsentContractPdfs: { removed: number } | { error: string };
  try {
    unsentContractPdfs = { removed: await sweepUnsentContractPdfs(admin, new Date()) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Unsent contract PDF sweep failed:", message);
    unsentContractPdfs = { error: message };
  }
  // Payments Stripe's messages may have missed, before anything is called overdue (0050).
  const payments = await step("Checking payments with Stripe", () => checkPayments(admin));
  // After the contracts above, so one executed just now is billed in the same run.
  const invoices = {
    made: await step("Making due invoices", () => raiseDueInvoices(admin)),
    sent: await step("Sending automatic invoices", () => sendWaitingInvoices(admin)),
    overdue: await step("Reporting overdue invoices", () => raiseOverdueInvoices(admin)),
    unsentPdfsRemoved: await step("Unsent invoice PDF sweep", () => sweepUnsentInvoicePdfs(admin, new Date())),
  };
  const messageAlerts = await step("Queueing message alerts", async () => {
    const queued = await admin.rpc("queue_message_alerts");
    if (queued.error !== null) throw new Error(queued.error.message);
    return { queued: queued.data };
  });
  const unsentMessageFiles = await step("Unsent message file sweep", async () => ({ removed: await sweepUnsentMessageFiles(admin, new Date()) }));
  const summary = await deliverDue(admin, { limit: 50, leaseSeconds: 120, publicOrigin: env.PUBLIC_ORIGIN }, resendTransportFromEnv());
  return data(
    {
      ...summary,
      leadReminders: sweep.error === null ? sweep.data : null,
      ...(sweep.error === null ? {} : { leadSweepError: sweep.error.message }),
      abandonedUploads: uploads,
      unsentProposals,
      contracts,
      unsentContractPdfs,
      payments,
      invoices,
      messageAlerts,
      unsentMessageFiles,
      expiredInvitationPay: expiredPay.error === null ? expiredPay.data : { error: expiredPay.error.message },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
