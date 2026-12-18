import { describe, expect, it } from "vitest";
import { jobCustomerSchema } from "~/lib/jobs.server";

const ID = "0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e";

describe("a job's customer on New job and Add customer", () => {
  it("a new customer needs a name", () => {
    const r = jobCustomerSchema.safeParse({ customerMode: "new", customerName: "  ", customerPhone: "717-555-0148" });
    expect(r.success ? null : r.error.issues[0]?.message).toBe("Add the customer's name.");
  });

  it("a new customer needs a phone or an email", () => {
    const r = jobCustomerSchema.safeParse({ customerMode: "new", customerName: "Rosa Alvarez" });
    expect(r.success ? null : r.error.issues[0]?.message).toBe("Add a phone number or an email.");
  });

  it("checks the phone and the email", () => {
    const phone = jobCustomerSchema.safeParse({ customerMode: "new", customerName: "Rosa", customerPhone: "555-01" });
    expect(phone.success ? null : phone.error.issues[0]?.message).toBe("Use a 10-digit phone number.");
    const email = jobCustomerSchema.safeParse({ customerMode: "new", customerName: "Rosa", customerEmail: "rosa@" });
    expect(email.success ? null : email.error.issues[0]?.message).toBe("Check the email address.");
  });

  it("stores the phone as digits and the email lowercase", () => {
    const r = jobCustomerSchema.parse({ customerMode: "new", customerName: " Rosa Alvarez ", customerPhone: "(717) 555-0148", customerEmail: " Rosa@Example.TEST ", invite: "on" });
    expect(r).toEqual({ customerId: null, name: "Rosa Alvarez", phone: "7175550148", email: "rosa@example.test", invite: true });
  });

  it("an existing customer needs to be picked", () => {
    const r = jobCustomerSchema.safeParse({ customerMode: "existing", customerId: "" });
    expect(r.success ? null : r.error.issues[0]?.message).toBe("Pick the customer, or add a new one.");
  });

  it("an existing customer is sent by id alone", () => {
    const r = jobCustomerSchema.parse({ customerMode: "existing", customerId: ID, customerName: "ignored" });
    expect(r).toEqual({ customerId: ID, name: null, phone: null, email: null, invite: false });
  });
});
