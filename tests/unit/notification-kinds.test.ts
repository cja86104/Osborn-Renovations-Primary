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
    });
  });
});
