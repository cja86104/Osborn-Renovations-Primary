/** What payments_card answers (0050), in its own key names. */
type Raw = Record<string, unknown>;

export const rawStaffPayment = (over: Raw = {}): Raw => ({
  id: "p1", method: "bank", amount_cents: 100000, status: "succeeded", bank_check_needed: false, started_on: "2027-03-01", received_on: "2027-03-02", mine: false,
  fee_cents: 500, reference: null, file_id: null, paid_by: "Dana Miller", recorded_by: null, refundable_cents: 100000, reversals: [], refunds: [], ...over,
});
export const rawStaffInvoice = (over: Raw = {}): Raw => ({
  id: "i1", number: 1004, name: "Deposit", amount_cents: 100000, state: "sent", due_on: "2027-03-05", sent_on: "2027-03-05", voided_on: null, paid_cents: 0, processing_cents: 0,
  balance_cents: 100000, overpaid_cents: 0, refunded_cents: 0, void_reason: null, send_when_ready: false, email_held: false, payments: [], ...over,
});
export const rawRow = (over: Raw = {}): Raw => ({ sort: 0, name: "Deposit", amount_cents: 100000, due_kind: "on_signing", due_on: null, stage: null, invoice: null, ...over });
export const rawCard = (over: Raw = {}): Raw => ({
  contract_id: "c1", cancelled: false, total_cents: 2048000, paid_cents: 682667, processing_cents: 0, still_to_pay_cents: 1365333, homeowners: ["Dana Miller", "Sam Miller"],
  send_automatically: false, messages_on: true, today: "2027-03-05", rows: [rawRow()], ...over,
});
