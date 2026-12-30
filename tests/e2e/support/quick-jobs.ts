import { adminClient } from "../../integration/support/clients";
import { signInAs, trackJob, type TestIdentity } from "../../integration/support/identities";

export type QuickJobFixture = { id: string; name: string; setTotal(cents: number, replaces?: string): Promise<void>; callOff(why: string): Promise<void> };

/** A quick job as the form makes one, by someone in the office, for a customer with no email address. */
export async function makeQuickJob(by: TestIdentity, o: { name: string; customer: string; going: string[]; totalCents?: number; at?: Date }): Promise<QuickJobFixture> {
  const client = await signInAs(by);
  const { data, error } = await client.rpc("create_quick_job", {
    p_name: o.name,
    p_site: { address_line1: "12 Test Lane", address_line2: null, city: "Carlisle", region: "PA", postal_code: "17013", site_lat: null, site_lng: null, site_pin_source: null },
    p_scheduled_at: (o.at ?? new Date()).toISOString(),
    p_going: o.going,
    p_total_cents: o.totalCents,
    p_work_details: "Drips under the basin.",
    p_customer_name: o.customer,
    p_phone: "7175550148",
  });
  if (error !== null) throw new Error(`create_quick_job: ${error.message}`);
  trackJob(data);
  return {
    id: data,
    name: o.name,
    async setTotal(cents, replaces) {
      const set = await client.rpc("set_quick_total", { p_job: data, p_total_cents: cents, p_replaces: replaces });
      if (set.error !== null || !(set.data as { ok: boolean }).ok) throw new Error(`set_quick_total: ${set.error?.message ?? JSON.stringify(set.data)}`);
    },
    async callOff(why) {
      const off = await client.rpc("call_off_quick_job", { p_job: data, p_reason: why });
      if (off.error !== null) throw new Error(`call_off_quick_job: ${off.error.message}`);
    },
  };
}

/** The job's total that isn't void, null when it has none. */
export async function liveTotal(jobId: string) {
  const { data, error } = await adminClient().from("invoices").select("id, amount_cents, link_key").eq("job_id", jobId).neq("status", "void").maybeSingle();
  if (error !== null) throw new Error(error.message);
  return data;
}

/** Starts a payment the way Pay does before it opens Stripe's page. Its id. */
export async function startQuickPayment(key: string | null | undefined): Promise<string> {
  const { data, error } = await adminClient().rpc("start_quick_payment", { p_key: key ?? "" });
  if (error !== null) throw new Error(error.message);
  const { payment } = data as { payment?: string };
  if (payment === undefined) throw new Error(`payment not started: ${JSON.stringify(data)}`);
  return payment;
}

/**
 * Notes a declined card, as asking Stripe does; the page stays open for another. The payment is given a Stripe page
 * Stripe has never heard of, so the app's own question gets no answer and the note stands.
 */
export async function declineQuickPayment(payment: string): Promise<void> {
  const page = await adminClient().rpc("attach_checkout_session", {
    p_payment: payment, p_session: `cs_test_e2e_${payment}`, p_url: "https://checkout.stripe.com/e2e", p_expires_at: new Date(Date.now() + 3_600_000).toISOString(),
  });
  if (page.error !== null) throw new Error(page.error.message);
  const claimed = await adminClient().rpc("claim_payment_check", { p_payment: payment });
  if (claimed.error !== null) throw new Error(claimed.error.message);
  const { error } = await adminClient().rpc("note_payment_declined", { p_payment: payment, p_declined: true });
  if (error !== null) throw new Error(error.message);
}

export async function moveQuickPayment(payment: string, status: "processing" | "succeeded"): Promise<void> {
  const { data, error } = await adminClient().rpc("record_payment_state", { p_payment: payment, p_status: status, p_bank_check: false });
  if (error !== null) throw new Error(error.message);
  if (!data) throw new Error(`the payment didn't move to ${status}`);
}
