import { describe, expect, it } from "vitest";
import { NOTIFICATION_KINDS } from "~/lib/notification-kinds";

describe("notification kinds", () => {
  it("lists every kind the database raises, with who receives it", () => {
    const byKind = Object.fromEntries(NOTIFICATION_KINDS.map((k) => [k.kind, [...k.roles]]));
    expect(byKind).toMatchObject({
      job_assigned: ["crew_lead", "crew", "sub", "homeowner"],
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
    });
  });

  it("labels the estimate kinds for the notification settings", () => {
    const labels = Object.fromEntries(NOTIFICATION_KINDS.map((k) => [k.kind, k.label]));
    expect(labels.estimate_started).toBe("When an estimate is started");
    expect(labels.estimate_version_saved).toBe("When someone saves a version of my lead's estimate");
    expect(labels.staff_added).toBe("When staff are added");
    expect(labels.proposal_opened).toBe("When a homeowner first opens a proposal");
    expect(labels.proposal_accepted).toBe("When a homeowner accepts a proposal");
    expect(labels.proposal_declined).toBe("When a homeowner declines a proposal");
    expect(labels.proposal_question).toBe("When a homeowner asks about a proposal");
    expect(labels.proposal_stale_attempt).toBe("When a homeowner tries to act on an old proposal");
  });
});
