import { describe, expect, it } from "vitest";
import { NOTIFICATION_KINDS } from "~/lib/notification-kinds";

describe("notification kinds", () => {
  it("lists every kind the database raises, with who receives it", () => {
    const byKind = Object.fromEntries(NOTIFICATION_KINDS.map((k) => [k.kind, [...k.roles]]));
    expect(byKind).toMatchObject({
      message: ["owner", "office", "crew_lead", "crew", "sub", "homeowner"],
      job_assigned: ["crew_lead", "crew", "sub", "homeowner"],
      quick_job_moved: ["crew_lead", "crew"],
      quick_job_called_off: ["crew_lead", "crew"],
      invitation_accepted: ["owner", "office"],
      job_created: ["owner", "office"],
      trade_partner_added: ["owner", "office"],
      trade_partner_removed: ["owner", "office"],
      trade_partner_restored: ["owner", "office"],
      lead_created: ["owner", "office"],
      lead_assigned: ["owner", "office"],
      lead_stalled: ["owner", "office"],
      lead_overdue: ["owner", "office"],
      estimate_started: ["owner", "office"],
      estimate_version_saved: ["owner", "office"],
      staff_added: ["owner", "office"],
      proposal_opened: ["owner", "office"],
      proposal_accepted: ["owner", "office"],
      proposal_declined: ["owner", "office"],
      proposal_question: ["owner", "office"],
      proposal_stale_attempt: ["owner", "office"],
      contract_opened: ["owner", "office"],
      contract_signed: ["owner", "office"],
      contract_ready_to_countersign: ["owner"],
      contract_executed: ["owner", "office"],
      invoice_to_review: ["owner", "office"],
      invoice_overdue: ["owner", "office"],
      quick_job_unpaid: ["owner", "office"],
      payment_received: ["owner", "office"],
      payment_failed: ["owner", "office"],
      payment_overpaid: ["owner"],
      payment_returned: ["owner", "office"],
      refund_failed: ["owner"],
      payment_taken_back: ["owner"],
    });
  });

  it("offers no switch for a homeowner's new invoice or payment, whose emails are the invoice and the receipt", () => {
    for (const kind of ["invoice_sent", "payment_confirmed"]) expect(NOTIFICATION_KINDS.map((k): string => k.kind)).not.toContain(kind);
  });

  it("labels the estimate kinds for the notification settings", () => {
    const labels = Object.fromEntries(NOTIFICATION_KINDS.map((k) => [k.kind, k.label]));
    expect(labels.message).toBe("When I get a message");
    expect(labels.estimate_started).toBe("When an estimate is started");
    expect(labels.estimate_version_saved).toBe("When someone saves a version of my lead's estimate");
    expect(labels.staff_added).toBe("When staff are added");
    expect(labels.proposal_opened).toBe("When a homeowner first opens a proposal");
    expect(labels.proposal_accepted).toBe("When a homeowner accepts a proposal");
    expect(labels.proposal_declined).toBe("When a homeowner declines a proposal");
    expect(labels.proposal_question).toBe("When a homeowner asks about a proposal");
    expect(labels.proposal_stale_attempt).toBe("When a homeowner tries to act on an old proposal");
    expect(labels.contract_opened).toBe("When a homeowner opens a contract");
    expect(labels.contract_signed).toBe("When a homeowner signs a contract");
    expect(labels.contract_ready_to_countersign).toBe("When a contract is ready to countersign");
    expect(labels.contract_executed).toBe("When a contract is executed");
  });
});
