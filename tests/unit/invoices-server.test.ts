import { describe, expect, it } from "vitest";
import type { StoredPdf } from "~/lib/files/stored-pdf.server";
import { billAfterExecutionWith, billPaymentWith, InvoiceError, invoiceErrorFor, paymentSettingsSchema, sendInvoiceWith, sendWaitingInvoicesWith, type SendInvoicePorts } from "~/lib/invoices.server";
import { shapeInvoiceView } from "~/lib/payments";
import { rawInvoice } from "./support/invoice-fixture";

const PDF: StoredPdf = { fileId: "f1", path: "f1/original", sha256: "a".repeat(64) };

function ports(opts: { fail?: string[]; finish?: boolean } = {}) {
  const calls: string[] = [];
  const step = <T,>(name: string, value: T, shown = name): Promise<T> => {
    calls.push(shown);
    return (opts.fail ?? []).includes(name) ? Promise.reject(new Error(name)) : Promise.resolve(value);
  };
  const p: SendInvoicePorts = {
    prepare: (id) => step("prepare", shapeInvoiceView(rawInvoice()), `prepare ${id}`),
    pdf: () => step("pdf", new Uint8Array([1])),
    store: () => step("store", PDF),
    finish: (id, day, pdf) => step("finish", opts.finish ?? true, `finish ${id} ${day} ${pdf.fileId}`),
    removePdf: (pdf) => step("remove", undefined, `remove ${pdf.fileId}`),
  };
  return { p, calls };
}

describe("sending an invoice", () => {
  it("prepares, draws, stores and finishes with the day on the PDF, and removes nothing", async () => {
    const { p, calls } = ports();
    expect(await sendInvoiceWith(p, "i1")).toBe(true);
    expect(calls).toEqual(["prepare i1", "pdf", "store", "finish i1 2027-03-04 f1"]);
  });

  it("a refusal, or a PDF that can't be drawn or stored, leaves nothing to clean up", async () => {
    for (const name of ["prepare", "pdf", "store"]) {
      const { p, calls } = ports({ fail: [name] });
      await expect(sendInvoiceWith(p, "i1")).rejects.toThrow(name);
      expect(calls.some((c) => c.startsWith("remove"))).toBe(false);
    }
  });

  it("removes its PDF when finishing fails, and says so when that fails too", async () => {
    const one = ports({ fail: ["finish"] });
    await expect(sendInvoiceWith(one.p, "i1")).rejects.toThrow("finish");
    expect(one.calls.at(-1)).toBe("remove f1");
    const both = ports({ fail: ["finish", "remove"] });
    await expect(sendInvoiceWith(both.p, "i1")).rejects.toBeInstanceOf(AggregateError);
  });

  it("removes its spare PDF when someone else sent it first", async () => {
    const { p, calls } = ports({ finish: false });
    expect(await sendInvoiceWith(p, "i1")).toBe(false);
    expect(calls.at(-1)).toBe("remove f1");
  });

  it("one invoice failing never holds up the next", async () => {
    const failed: string[] = [];
    const result = await sendWaitingInvoicesWith(
      () => Promise.resolve(["a", "b", "c"]),
      (id) => (id === "a" ? Promise.reject(new Error("no")) : Promise.resolve(id === "b")),
      (id) => failed.push(id),
    );
    expect(result).toEqual({ sent: 1, failed: 1 });
    expect(failed).toEqual(["a"]);
  });
});

describe("billing right after the last signature", () => {
  it("makes the contract's invoices, then sends the automatic ones", async () => {
    const calls: string[] = [];
    await billAfterExecutionWith({ raise: () => { calls.push("raise"); return Promise.resolve(); }, send: () => { calls.push("send"); return Promise.resolve(); }, report: () => calls.push("report") });
    expect(calls).toEqual(["raise", "send"]);
  });

  it("a failure is reported and never undoes the contract's execution: the cron tries again", async () => {
    for (const broken of ["raise", "send"]) {
      const reported: unknown[] = [];
      const step = (name: string) => () => (name === broken ? Promise.reject(new Error(name)) : Promise.resolve());
      await expect(billAfterExecutionWith({ raise: step("raise"), send: step("send"), report: (e) => reported.push(e) })).resolves.toBeUndefined();
      expect(reported).toHaveLength(1);
    }
  });
});

it("words database refusals for people and hides the rest", () => {
  expect(invoiceErrorFor({ code: "22023", message: "This invoice is already void." }).message).toBe("This invoice is already void.");
  expect(invoiceErrorFor({ code: "P0002", message: "Invoice not found" }).message).toBe("That invoice no longer exists. Reload the page.");
  expect(invoiceErrorFor({ code: "40P01", message: "deadlock detected" }).message).toBe("Someone else changed this invoice. Reload to see it.");
  expect(invoiceErrorFor({ code: "XX000", message: "relation secret" })).toBeInstanceOf(InvoiceError);
  expect(invoiceErrorFor({ code: "XX000", message: "relation secret" }).message).not.toContain("secret");
});

describe("Stage reached and Bill now", () => {
  type State = { number: number; status: "review" | "open" | "void"; automatic: boolean };
  function ports(states: State[], send: () => Promise<boolean> = () => Promise.resolve(true)) {
    const calls: string[] = [];
    return {
      calls,
      p: {
        bill: () => { calls.push("bill"); return Promise.resolve("i1"); },
        read: () => { const s = states.length > 1 ? states.shift() : states[0]; if (s === undefined) throw new Error("no state"); return Promise.resolve(s); },
        send: (id: string) => { calls.push(`send ${id}`); return send(); },
      },
    };
  }

  it("holds the invoice for review, or sends it at once", async () => {
    const held = ports([{ number: 1004, status: "review", automatic: false }]);
    expect(await billPaymentWith(held.p)).toEqual({ number: 1004, outcome: "review" });
    expect(held.calls).toEqual(["bill"]);
    const auto = ports([{ number: 1004, status: "review", automatic: true }]);
    expect(await billPaymentWith(auto.p)).toEqual({ number: 1004, outcome: "sent" });
    expect(auto.calls).toEqual(["bill", "send i1"]);
  });

  it("says so when the payment was already sent", async () => {
    const { p, calls } = ports([{ number: 1004, status: "open", automatic: true }]);
    expect(await billPaymentWith(p)).toEqual({ number: 1004, outcome: "already" });
    expect(calls).toEqual(["bill"]);
  });

  it("a failed automatic send leaves it to the cron, unless the cron had just sent it", async () => {
    const no = () => Promise.reject(new InvoiceError("no"));
    expect(await billPaymentWith(ports([{ number: 1004, status: "review", automatic: true }], no).p)).toEqual({ number: 1004, outcome: "waiting" });
    expect(await billPaymentWith(ports([{ number: 1004, status: "review", automatic: true }, { number: 1004, status: "open", automatic: true }], no).p)).toEqual({ number: 1004, outcome: "sent" });
  });
});

describe("Settings · Payments", () => {
  const read = (when: string, cardLimit: string) => paymentSettingsSchema.safeParse({ when, cardLimit });
  it("reads the choice and the card limit in cents; empty takes no cards", () => {
    expect(read("hold", "$10,000.00").data).toEqual({ sendAutomatically: false, cardLimitCents: 1000000 });
    expect(read("auto", "  ").data).toEqual({ sendAutomatically: true, cardLimitCents: null });
    expect(read("auto", "999999.99").data?.cardLimitCents).toBe(99999999);
  });
  it("refuses zero, a minus, more than Stripe takes, and anything that isn't money", () => {
    for (const bad of ["0", "$0.00", "-5", "1000000", "12.345", "ten"]) expect(read("hold", bad).success, bad).toBe(false);
    expect(read("sometimes", "").success).toBe(false);
  });
});
