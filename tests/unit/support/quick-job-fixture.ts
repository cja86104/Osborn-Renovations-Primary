import { rawStaffInvoice } from "./payments-card-fixture";

export const KEY = "a1".repeat(32);
export const INVOICE = "0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e";
/** What `quick_pay_view` answers (0054). */
export const rawQuickPay = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  state: "open", name: "Leaking kitchen sink", day: "2027-03-04", number: 1012, amount_cents: 18500, balance_cents: 18500,
  paid_at: null, paid_on: null, method: null, refunded_cents: 0, live_payment: null, declined: false, ...over,
});
/** A total in what `quick_job_for_taker` answers (0054). */
export const rawTotal = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  invoice: INVOICE, key: KEY, state: "open", amount_cents: 18500, balance_cents: 18500, live_payment: null, declined: false, paid_at: null, paid_on: null, method: null, ...over,
});
export const rawTake = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  job_id: "3f1e2d3c-4b5a-4968-8778-695a4b3c2d1e", name: "Leaking kitchen sink", scheduled_at: "2027-03-04T18:30:00+00:00", called_off: false, customer_name: "Rosa Alvarez", customer_phone: "7175550148",
  address: { line1: "122 S Pitt St", line2: null, city: "Carlisle", region: "PA", postal_code: "17013" }, total: rawTotal(), ...over,
});
/** What `quick_job_card` answers for owner and office (0054): a total set at 2:14 PM Eastern on Mar 4, 2027. */
export const rawCardTotal = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  ...rawStaffInvoice({ id: INVOICE, number: 1012, name: "Leaking kitchen sink", amount_cents: 18500, balance_cents: 18500, due_on: "2027-03-04", sent_on: "2027-03-04" }),
  key: KEY, set_by: "Marcus Reed", set_at: "2027-03-04T19:14:00+00:00", live_payment: null, declined: false, ...over,
});
export const rawQuickCard = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  job_id: "3f1e2d3c-4b5a-4968-8778-695a4b3c2d1e", today: "2027-03-04", scheduled_at: "2027-03-04T18:30:00+00:00", customer_name: "Rosa Alvarez", going: ["Marcus Reed"], called_off: null, total: rawCardTotal(), ...over,
});
