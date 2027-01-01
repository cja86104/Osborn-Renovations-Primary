import type { AppRole } from "./auth/roles";

/** Every notification kind the database can raise (0018 adds the org-staff job and trade partner kinds, 0025–0027 the lead kinds, 0035 the estimate kinds, 0037 staff_added, 0038 the proposal kinds, 0044 the contract kinds, 0049 the invoice kinds, 0050 and 0051 the payment kinds, 0053 and 0054 the quick job kinds, 0058 message), with who can receive it. The homeowner's invoice_sent (0049) and payment_confirmed (0050) aren't here: they always show, and their email is the invoice email or the receipt, so a switch would do nothing. */
export const NOTIFICATION_KINDS = [
  { kind: "message", label: "When I get a message", roles: ["owner", "office", "crew_lead", "crew", "sub", "homeowner"] },
  { kind: "job_assigned", label: "When I'm added to a job", roles: ["crew_lead", "crew", "sub", "homeowner"] },
  { kind: "quick_job_moved", label: "When a quick job I'm going to changes time", roles: ["crew_lead", "crew"] },
  { kind: "quick_job_called_off", label: "When a quick job I'm going to is called off", roles: ["crew_lead", "crew"] },
  { kind: "invitation_accepted", label: "When someone accepts my invitation", roles: ["owner", "office"] },
  { kind: "job_created", label: "When a job is created", roles: ["owner", "office"] },
  { kind: "trade_partner_added", label: "When a trade partner is added", roles: ["owner", "office"] },
  { kind: "trade_partner_removed", label: "When a trade partner is removed", roles: ["owner", "office"] },
  { kind: "trade_partner_restored", label: "When a trade partner is added back", roles: ["owner", "office"] },
  { kind: "lead_created", label: "When a lead is added", roles: ["owner", "office"] },
  { kind: "lead_assigned", label: "When a lead is given to me", roles: ["owner", "office"] },
  { kind: "lead_stalled", label: "When a lead sits too long", roles: ["owner", "office"] },
  { kind: "lead_overdue", label: "When a lead's next step is overdue", roles: ["owner", "office"] },
  { kind: "estimate_started", label: "When an estimate is started", roles: ["owner", "office"] },
  { kind: "estimate_version_saved", label: "When someone saves a version of my lead's estimate", roles: ["owner", "office"] },
  { kind: "staff_added", label: "When staff are added", roles: ["owner", "office"] },
  { kind: "proposal_opened", label: "When a homeowner first opens a proposal", roles: ["owner", "office"] },
  { kind: "proposal_accepted", label: "When a homeowner accepts a proposal", roles: ["owner", "office"] },
  { kind: "proposal_declined", label: "When a homeowner declines a proposal", roles: ["owner", "office"] },
  { kind: "proposal_question", label: "When a homeowner asks about a proposal", roles: ["owner", "office"] },
  { kind: "proposal_stale_attempt", label: "When a homeowner tries to act on an old proposal", roles: ["owner", "office"] },
  { kind: "contract_opened", label: "When a homeowner opens a contract", roles: ["owner", "office"] },
  { kind: "contract_signed", label: "When a homeowner signs a contract", roles: ["owner", "office"] },
  { kind: "contract_ready_to_countersign", label: "When a contract is ready to countersign", roles: ["owner"] },
  { kind: "contract_executed", label: "When a contract is executed", roles: ["owner", "office"] },
  { kind: "invoice_to_review", label: "When an invoice is ready to review", roles: ["owner", "office"] },
  { kind: "invoice_overdue", label: "When an invoice is overdue", roles: ["owner", "office"] },
  { kind: "quick_job_unpaid", label: "When a quick job isn't paid by the next morning", roles: ["owner", "office"] },
  { kind: "payment_received", label: "When a payment arrives", roles: ["owner", "office"] },
  { kind: "payment_failed", label: "When a payment doesn't go through", roles: ["owner", "office"] },
  { kind: "payment_overpaid", label: "When an invoice is overpaid", roles: ["owner"] },
  { kind: "payment_returned", label: "When a payment is returned or disputed", roles: ["owner", "office"] },
  { kind: "refund_failed", label: "When a refund doesn't go through", roles: ["owner"] },
  { kind: "payment_taken_back", label: "When a recorded payment is taken back", roles: ["owner"] },
] as const satisfies readonly { kind: string; label: string; roles: readonly AppRole[] }[];

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number]["kind"];

export function notificationKindsFor(role: AppRole) {
  return NOTIFICATION_KINDS.filter((k) => (k.roles as readonly AppRole[]).includes(role));
}
