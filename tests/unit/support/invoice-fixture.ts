/** What an invoice's PDF is drawn from: prepare_invoice_send's answer with the contract's own company details. */
export function rawInvoice(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e",
    number: 1004,
    place: 2,
    of: 3,
    name: "Cabinets installed",
    due_kind: "at_stage",
    stage: "Cabinets set and level",
    job_name: "Kitchen remodel",
    address: "418 Walnut St, Carlisle, PA",
    homeowners: ["Dana Miller", "Sam Miller"],
    amount_cents: 682667,
    contract_total_cents: 2048000,
    revision: 1,
    signed_on: "2026-12-20",
    day: "2027-03-04",
    company: { legal_name: "Osborn Renovations LLC", identifiers: [{ label: "PA HIC", value: "PA000000" }] },
    ...over,
  };
}
