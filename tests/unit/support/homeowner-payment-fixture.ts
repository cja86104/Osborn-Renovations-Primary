/** What invoice_for_homeowner and my_payments answer (0050), in their own key names. */
type Raw = Record<string, unknown>;

export const INVOICE = "0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e";
export const JOB = "3f1e2d3c-4b5a-4968-8778-695a4b3c2d1e";

export const rawPayment = (over: Raw = {}): Raw => ({
  id: "p1", method: "bank", amount_cents: 682667, status: "started", bank_check_needed: false, started_on: "2027-03-04", received_on: null, mine: true, reversals: [], refunds: [], ...over,
});

const money = (over: Raw = {}): Raw => ({
  id: INVOICE, number: 1004, name: "Cabinets installed", amount_cents: 682667, state: "sent", due_on: "2027-03-04", sent_on: "2027-03-04", voided_on: null,
  paid_cents: 0, processing_cents: 0, balance_cents: 682667, overpaid_cents: 0, refunded_cents: 0, payments: [], ...over,
});

export const rawHomeownerInvoice = (over: Raw = {}): Raw => ({
  ...money(),
  place: 2, of: 3, due_kind: "at_stage", stage: "Cabinets set and level", job_id: JOB, job_name: "Kitchen remodel", address: "418 Walnut St, Carlisle, PA", company: "Osborn Renovations LLC",
  pdf_file_id: "4f1e2d3c-4b5a-4968-8778-695a4b3c2d1e", payable: true, card: { offered: true, limit_cents: 1000000 },
  contract: { total_cents: 2048000, paid_cents: 682667, cancelled: false },
  ...over,
});

export const rawMyPayments = (over: Raw = {}): Raw & { payments: Raw[] } => ({
  job_id: JOB, job_name: "Kitchen remodel", contract_id: "5f1e2d3c-4b5a-4968-8778-695a4b3c2d1e", cancelled: false, total_cents: 2048000, paid_cents: 682667,
  payments: [
    {
      place: 1, name: "Deposit", amount_cents: 682667, due_kind: "on_signing", due_on: null, stage: null,
      invoice: money({
        id: "1f1e2d3c-4b5a-4968-8778-695a4b3c2d1e", number: 1003, name: "Deposit", state: "paid", due_on: "2026-12-22", sent_on: "2026-12-22", paid_cents: 682667, balance_cents: 0,
        payments: [rawPayment({ status: "succeeded", received_on: "2026-12-28" })],
      }),
    },
    { place: 2, name: "Cabinets installed", amount_cents: 682667, due_kind: "at_stage", due_on: null, stage: "Cabinets set and level", invoice: money() },
    { place: 3, name: "Completion", amount_cents: 682666, due_kind: "on_date", due_on: "2027-03-26", stage: null, invoice: null },
  ],
  ...over,
});
