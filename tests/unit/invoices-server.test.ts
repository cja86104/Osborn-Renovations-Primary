import { describe, expect, it } from "vitest";
import type { StoredPdf } from "~/lib/files/stored-pdf.server";
import { billAfterExecutionWith, InvoiceError, invoiceErrorFor, sendInvoiceWith, sendWaitingInvoicesWith, type SendInvoicePorts } from "~/lib/invoices.server";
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
