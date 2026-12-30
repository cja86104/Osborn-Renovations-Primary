import { describe, expect, it } from "vitest";
import { renderContractExecutedEmail, renderContractSigningEmail, renderProposalEmail, renderProposalNudgeEmail, renderVisitConfirmationEmail, renderVisitReminderEmail } from "~/lib/email/templates";
import { HOMEOWNER_TEMPLATES, payKeyFor, renderQueuedEmail } from "~/lib/outbound/queue.server";
import { fakeSupabase } from "./support/supabase-http";

const visit = {
  companyName: "Osborn Renovations",
  companyPhone: "717-555-0100",
  customerName: "Ray Keller",
  startsAt: "2026-12-12T13:00:00Z",
  timezone: "America/New_York",
  addressLine: "14 Pine St, Carlisle",
};

describe("homeowner emails (Phase 2 spec §6)", () => {
  it("the visit confirmation names the company and the time in the company's timezone, with no link", () => {
    const email = renderVisitConfirmationEmail(visit);
    expect(email.subject).toBe("Osborn Renovations: your site visit is booked");
    expect(email.text).toContain("Saturday, December 12 at 8:00 AM");
    expect(email.text).toContain("14 Pine St, Carlisle");
    expect(email.text).toContain("717-555-0100");
    expect(email.html).not.toMatch(/https?:/);
    expect(email.text).not.toMatch(/https?:/);
  });

  it("the reminder says tomorrow", () => {
    const email = renderVisitReminderEmail(visit);
    expect(email.subject).toBe("Osborn Renovations: see you tomorrow");
    expect(email.text).toContain("8:00 AM");
  });

  it("the nudge names the job and leaves the phone out when the company has none", () => {
    const email = renderProposalNudgeEmail({ companyName: "Osborn Renovations", companyPhone: null, customerName: "Dana Miller", jobLine: "Kitchen remodel" });
    expect(email.text).toContain("Kitchen remodel");
    expect(email.text).not.toContain("null");
    expect(email.html).not.toMatch(/https?:/);
  });

  it("escapes markup", () => {
    const email = renderVisitConfirmationEmail({ ...visit, customerName: "<b>Ray</b>" });
    expect(email.html).not.toContain("<b>Ray</b>");
    expect(email.html).toContain("&lt;b&gt;Ray&lt;/b&gt;");
  });

  it("queued payloads render, and a malformed time is refused", () => {
    expect(renderQueuedEmail("visit_reminder", visit, "https://www.example.com").subject).toContain("tomorrow");
    expect(renderQueuedEmail("proposal_nudge", { ...visit, jobLine: "Bathroom" }, "https://www.example.com").text).toContain("Bathroom");
    expect(() => renderQueuedEmail("visit_confirmation", { ...visit, startsAt: "soon" }, "https://www.example.com")).toThrow();
  });
});

describe("the proposal email (Phase 3B spec §6)", () => {
  const key = "a".repeat(64);
  const payload = { key, companyName: "Osborn Renovations", customerName: "Dana Miller", title: "Kitchen remodel", expiresOn: "2027-01-15" };

  it("links to the proposal on this installation, built from the sending server's origin", () => {
    const email = renderQueuedEmail("proposal", payload, "https://www.example.com/anything");
    expect(email.subject).toBe("Osborn Renovations: your proposal for Kitchen remodel");
    expect(email.text).toContain(`https://www.example.com/proposal/${key}`);
    expect(email.html).toContain(`href="https://www.example.com/proposal/${key}"`);
    expect(email.text).toContain("January 15, 2027");
    expect(email.text).toContain("Hi Dana Miller,");
  });

  it("refuses a payload with a link or a malformed key", () => {
    expect(() => renderQueuedEmail("proposal", { ...payload, key: "https://evil.example/x" }, "https://www.example.com")).toThrow();
    expect(() => renderQueuedEmail("proposal", { ...payload, expiresOn: "soon" }, "https://www.example.com")).toThrow();
  });

  it("escapes markup", () => {
    const email = renderProposalEmail({ companyName: "Osborn", customerName: "<b>Dana</b>", title: "<i>Kitchen</i>", expiresOn: "2027-01-15", url: "https://www.example.com/proposal/x" });
    expect(email.html).not.toContain("<b>Dana</b>");
    expect(email.html).not.toContain("<i>Kitchen</i>");
  });

  it("is a homeowner message, so deliverDue checks it is still due", () => {
    expect(HOMEOWNER_TEMPLATES).toContain("proposal");
  });
});

describe("the contract emails (Phase 4 Task 7)", () => {
  const key = "b".repeat(64);
  const signing = { key, companyName: "Osborn Renovations", signerName: "Dana Miller", title: "Kitchen remodel", revision: 1 };
  const contractId = "0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e";
  const pdf = { filename: "Signed contract - Kitchen remodel.pdf", content: new Uint8Array([1, 2, 3]) };

  it("the signing email links to the signer's own page on this installation", () => {
    const email = renderQueuedEmail("contract_signing", signing, "https://www.example.com/anything");
    expect(email.subject).toBe("Osborn Renovations: your contract for Kitchen remodel is ready to sign");
    expect(email.text).toContain(`https://www.example.com/sign/${key}`);
    expect(email.html).toContain(`href="https://www.example.com/sign/${key}"`);
    expect(email.text).toContain("Hi Dana Miller,");
    expect(email.attachments).toBeUndefined();
  });

  it("refuses a malformed key and ignores a link stored with the payload", () => {
    expect(() => renderQueuedEmail("contract_signing", { ...signing, key: "https://evil.example/x" }, "https://www.example.com")).toThrow();
    const email = renderQueuedEmail("contract_signing", { ...signing, url: "https://evil.example/x" }, "https://www.example.com");
    expect(email.html + email.text).not.toContain("evil.example");
  });

  it("the executed email carries the PDF and links to the contract in the portal", () => {
    const email = renderContractExecutedEmail({ companyName: "Osborn Renovations", signerName: "Dana Miller", title: "Kitchen remodel", contractId }, "https://www.example.com/x", pdf);
    expect(email.subject).toBe("Osborn Renovations: your signed contract for Kitchen remodel");
    expect(email.text).toContain(`https://www.example.com/portal/contracts/${contractId}`);
    expect(email.html).toContain(`href="https://www.example.com/portal/contracts/${contractId}"`);
    expect(email.attachments).toEqual([pdf]);
  });

  it("escapes markup in both", () => {
    const data = { companyName: "Osborn", signerName: "<b>Dana</b>", title: "<i>Kitchen</i>" };
    for (const email of [
      renderContractSigningEmail({ ...data, key }, "https://www.example.com"),
      renderContractExecutedEmail({ ...data, contractId }, "https://www.example.com", pdf),
    ]) {
      expect(email.html).not.toContain("<b>Dana</b>");
      expect(email.html).not.toContain("<i>Kitchen</i>");
      expect(email.html).toContain("&lt;b&gt;Dana&lt;/b&gt;");
    }
  });

  it("are homeowner messages, so deliverDue checks they are still due", () => {
    expect(HOMEOWNER_TEMPLATES).toEqual(expect.arrayContaining(["contract_signing", "contract_executed"]));
  });
});

describe("the invoice email (Phase 5A spec §6)", () => {
  const id = "0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e";
  const payload = { invoice: id, number: 1004, name: "Cabinets installed", amountCents: 682667, dueOn: "2027-03-04", signerName: "Dana Miller", jobName: "Kitchen remodel", companyName: "Osborn Renovations" };

  it("says what is due and when, and links to the invoice on this installation", () => {
    const email = renderQueuedEmail("invoice", payload, "https://app.example.com/anything");
    expect(email.subject).toBe("Osborn Renovations: invoice 1004 for $6,826.67");
    expect(email.text).toContain("Hi Dana Miller,");
    expect(email.text).toContain("Invoice 1004 for Cabinets installed on Kitchen remodel is ready. $6,826.67 is due March 4, 2027.");
    expect(email.text).toContain(`https://app.example.com/portal/invoices/${id}`);
    expect(email.html).toContain(`href="https://app.example.com/portal/invoices/${id}"`);
    expect(email.attachments).toBeUndefined();
  });

  it("escapes markup, and refuses a payload whose id isn't one", () => {
    expect(renderQueuedEmail("invoice", { ...payload, jobName: "<b>Kitchen</b>" }, "https://app.example.com").html).not.toContain("<b>Kitchen</b>");
    expect(() => renderQueuedEmail("invoice", { ...payload, invoice: "../office" }, "https://app.example.com")).toThrow();
  });

  it("is checked again just before it is sent", () => {
    expect(HOMEOWNER_TEMPLATES).toContain("invoice");
  });
});

describe("receipts and failed payments (Phase 5A spec §6)", () => {
  const invoice = "0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e";
  const base = {
    payment: "1f1e2d3c-4b5a-4968-8778-695a4b3c2d1e", invoice, number: 1004, name: "Cabinets installed", method: "bank", amountCents: 682667, balanceCents: 0,
    receivedOn: "2027-03-09", signerName: "Dana Miller", jobName: "Kitchen remodel", companyName: "Osborn Renovations",
  };
  const origin = "https://app.example.com/anything";

  it("a receipt says what arrived, how and when, and that the invoice is paid", () => {
    const email = renderQueuedEmail("payment_received", base, origin);
    expect(email.subject).toBe("Osborn Renovations: payment received, $6,826.67");
    expect(email.text).toContain("We received $6,826.67 by bank transfer on March 9, 2027 for invoice 1004, Cabinets installed, on Kitchen remodel. The invoice is paid.");
    expect(email.text).toContain(`https://app.example.com/portal/invoices/${invoice}`);
  });

  it("a part-payment says what is left, and other ways of paying aren't named", () => {
    const text = renderQueuedEmail("payment_received", { ...base, method: "other", amountCents: 100000, balanceCents: 582667 }, origin).text;
    expect(text).toContain("We received $1,000.00 on March 9, 2027");
    expect(text).toContain("$5,826.67 is still to pay on it.");
  });

  it("a quick job's receipt and refund open its own page, and the key comes from the database, never the queue", async () => {
    const key = "a1".repeat(32);
    const quick = { ...base, name: "Leaking kitchen sink", jobName: "Leaking kitchen sink", method: "card", number: 1012, amountCents: 18500 };
    const receipt = renderQueuedEmail("payment_received", quick, origin, key);
    expect(receipt.text).toContain("We received $185.00 by card on March 9, 2027 for Leaking kitchen sink. It is paid in full.");
    expect(receipt.text).toContain(`https://app.example.com/pay/${key}`);
    expect(receipt.text).not.toMatch(/portal|invoice/i);
    expect(renderQueuedEmail("payment_received", { ...quick, balanceCents: 500 }, origin, key).text).toContain("$5.00 is still to pay.");
    const refund: Record<string, unknown> = { ...quick };
    delete refund.balanceCents;
    const back = renderQueuedEmail("refund", refund, origin, key);
    expect(back.text).toContain("We refunded $185.00 of your payment for Leaking kitchen sink to the card it came from.");
    expect(back.text).toContain(`/pay/${key}`);
    const db = fakeSupabase({ tables: { invoices: [{ id: invoice, link_key: key }] }, rpc: {}, storage: {} });
    expect(await payKeyFor(db, "payment_received", { ...quick, key: "b2".repeat(32) })).toBe(key);
    expect(await payKeyFor(db, "refund", { ...refund, invoice: "3f1e2d3c-4b5a-4968-8778-695a4b3c2d1e" })).toBeNull();
    expect(await payKeyFor(db, "invoice", quick)).toBeNull();
  });

  it("a failed payment says nothing was taken and how to go on", () => {
    const email = renderQueuedEmail("payment_failed", { ...base, balanceCents: 682667, receivedOn: null }, origin);
    expect(email.subject).toBe("Osborn Renovations: your payment didn't go through");
    expect(email.text).toContain("The bank transfer of $6,826.67 for invoice 1004, Cabinets installed, on Kitchen remodel didn't go through, so nothing was taken.");
  });

  it("a refund says how much, where it went and that nothing is due again, never why", () => {
    const refund = { invoice, number: base.number, name: base.name, method: base.method, signerName: base.signerName, jobName: base.jobName, companyName: base.companyName };
    const email = renderQueuedEmail("refund", { ...refund, refund: base.payment, amountCents: 50000, reason: "Secret reason" }, origin);
    expect(email.subject).toBe("Osborn Renovations: refund of $500.00");
    expect(email.text).toContain("We refunded $500.00 of your payment for invoice 1004, Cabinets installed, on Kitchen remodel to the bank account it came from.");
    expect(email.text).toContain("doesn't make this amount due again");
    expect(email.text).not.toContain("Secret reason");
    expect(renderQueuedEmail("refund", { ...refund, method: "check", amountCents: 50000 }, origin).text).toContain("on Kitchen remodel.");
    expect(HOMEOWNER_TEMPLATES).toContain("refund");
  });

  it("neither ever shows a fee or a Stripe id, even one that got into the queue", () => {
    for (const template of ["payment_received", "payment_failed"]) {
      let shown = "";
      try {
        const email = renderQueuedEmail(template, { ...base, feeCents: 77777, stripeChargeId: "ch_secret", stripePaymentIntentId: "pi_secret" }, origin);
        shown = `${email.subject} ${email.text} ${email.html}`;
      } catch {
        // Refusing to send it is as good.
      }
      expect(shown).not.toMatch(/777\.77|77777|_secret|\bfee/i);
    }
  });

  it("both are checked again just before they are sent, and refuse an id that isn't one", () => {
    for (const template of ["payment_received", "payment_failed"]) {
      expect(HOMEOWNER_TEMPLATES).toContain(template);
      expect(() => renderQueuedEmail(template, { ...base, invoice: "../office" }, origin)).toThrow();
    }
  });
});
