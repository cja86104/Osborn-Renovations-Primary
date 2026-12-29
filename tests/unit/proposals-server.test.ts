import { describe, expect, it, vi } from "vitest";
import { UploadError } from "~/lib/files/upload.server";
import {
  acceptSchema,
  declineSchema,
  proposalErrorFor,
  ProposalError,
  questionSchema,
  requestIp,
  sendProposalSchema,
  sendProposalWith,
  sweepUnsentProposalsWith,
  type SendPorts,
} from "~/lib/proposals.server";
import { shapeProposalView } from "~/lib/proposals";
import { raw } from "./support/proposal-fixture";

const VERSION = "11111111-1111-4111-8111-111111111111";

function ports(fail?: "view" | "pdf" | "upload" | "finish") {
  const calls: string[] = [];
  const p: SendPorts = {
    prepare: () => {
      calls.push("prepare");
      return Promise.resolve("p1");
    },
    view: () => {
      calls.push("view");
      return fail === "view" ? Promise.reject(new Error("view")) : Promise.resolve(shapeProposalView(raw("option_totals")));
    },
    pdf: () => {
      calls.push("pdf");
      return fail === "pdf" ? Promise.reject(new Error("pdf")) : Promise.resolve(new Uint8Array([37, 80, 68, 70]));
    },
    upload: () => {
      calls.push("upload");
      return fail === "upload" ? Promise.reject(new Error("upload")) : Promise.resolve("f1");
    },
    finish: (id, fileId) => {
      calls.push(`finish ${id} ${fileId}`);
      return fail === "finish" ? Promise.reject(new Error("finish")) : Promise.resolve("k".repeat(64));
    },
    discard: (id) => {
      calls.push(`discard ${id}`);
      return Promise.resolve();
    },
  };
  return { p, calls };
}

const input = sendProposalSchema.parse({ versionId: VERSION, email: "Dana@Example.test", priceView: "option_totals" });

describe("sending a proposal", () => {
  it("prepares, draws, stores and finishes, and discards nothing when it all works", async () => {
    const { p, calls } = ports();
    expect(await sendProposalWith(p, input)).toEqual({ proposalId: "p1", linkKey: "k".repeat(64) });
    expect(calls).toEqual(["prepare", "view", "pdf", "upload", "finish p1 f1"]);
  });

  for (const step of ["view", "pdf", "upload", "finish"] as const) {
    it(`discards the proposal when ${step} fails, and still reports the failure`, async () => {
      const { p, calls } = ports(step);
      await expect(sendProposalWith(p, input)).rejects.toThrow(step);
      expect(calls.at(-1)).toBe("discard p1");
    });
  }

  // 28 Dec 2026: a PDF that storage refused replaced the whole lead page with "Something went wrong".
  it("says nothing was sent when the PDF can't be stored, and logs why", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const { p, calls } = ports();
      const failure = new UploadError("storage_failed", "The file couldn't be stored. Please try again.", new Error("storage is down"));
      p.upload = () => Promise.reject(failure);
      const error: unknown = await sendProposalWith(p, input).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ProposalError);
      expect(error).toHaveProperty("message", "The proposal couldn't be sent. Nothing went out: try again.");
      expect(calls.at(-1)).toBe("discard p1");
      expect(log).toHaveBeenCalledWith("Proposal p1 couldn't be sent.", failure);
    } finally {
      log.mockRestore();
    }
  });
});

describe("proposal forms", () => {
  it("cleans the send form and keeps to its lengths", () => {
    const parsed = sendProposalSchema.parse({
      versionId: VERSION,
      email: "  Dana@Example.test ",
      priceView: "line_items",
      paymentSchedule: "  1/3 deposit\r\n1/3 at rough-in  ",
      timing: "",
      expiresOn: "2027-01-15",
    });
    expect(parsed).toEqual({ versionId: VERSION, email: "dana@example.test", priceView: "line_items", paymentSchedule: "1/3 deposit\n1/3 at rough-in", timing: null, expiresOn: "2027-01-15" });
    expect(sendProposalSchema.safeParse({ ...parsed, paymentSchedule: "x".repeat(1001) }).success).toBe(false);
    expect(sendProposalSchema.safeParse({ ...parsed, timing: "x".repeat(301) }).success).toBe(false);
    expect(sendProposalSchema.safeParse({ ...parsed, email: "not an email" }).success).toBe(false);
    expect(sendProposalSchema.safeParse({ ...parsed, priceView: "everything" }).success).toBe(false);
    expect(sendProposalSchema.safeParse({ ...parsed, expiresOn: "soon" }).success).toBe(false);
  });

  it("counts characters, not UTF-16 units", () => {
    expect(sendProposalSchema.safeParse({ ...input, timing: "🏠".repeat(300) }).success).toBe(true);
  });

  it("needs a typed name and picks to accept", () => {
    expect(acceptSchema.parse({ picks: '{"a":"b"}', totalCents: "2048000", typedName: "  Dana Miller " })).toEqual({ picks: { a: "b" }, totalCents: 2048000, typedName: "Dana Miller" });
    expect(acceptSchema.safeParse({ picks: "{}", totalCents: "1", typedName: "  " }).success).toBe(false);
    expect(acceptSchema.safeParse({ picks: "{}", totalCents: "1", typedName: "x".repeat(121) }).success).toBe(false);
    expect(acceptSchema.safeParse({ picks: "not json", totalCents: "1", typedName: "Dana" }).success).toBe(false);
    expect(acceptSchema.safeParse({ picks: '{"a":1}', totalCents: "1", typedName: "Dana" }).success).toBe(false);
    expect(acceptSchema.safeParse({ picks: "{}", totalCents: "-1", typedName: "Dana" }).success).toBe(false);
  });

  it("keeps a decline reason and a question to their lengths", () => {
    expect(declineSchema.parse({ reason: "" })).toEqual({ reason: null });
    expect(declineSchema.safeParse({ reason: "x".repeat(1001) }).success).toBe(false);
    expect(questionSchema.safeParse({ question: " " }).success).toBe(false);
    expect(questionSchema.safeParse({ question: "x".repeat(2001) }).success).toBe(false);
    expect(questionSchema.parse({ question: " When can you start? " })).toEqual({ question: "When can you start?" });
  });
});

describe("request details", () => {
  it("takes the first forwarded address", () => {
    expect(requestIp(new Request("https://x.test", { headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.1" } }))).toBe("203.0.113.7");
    expect(requestIp(new Request("https://x.test"))).toBeNull();
  });

  it("words database refusals for people", () => {
    expect(proposalErrorFor({ code: "22023", message: "Homeowner emails are off." })).toEqual(new ProposalError("Homeowner emails are off."));
    expect(proposalErrorFor({ code: "P0002", message: "Proposal not found" }).message).toBe("That proposal no longer exists. Reload the page.");
    expect(proposalErrorFor({ code: "42501", message: "This proposal isn't yours to open." }).message).toBe("This proposal isn't yours to open.");
  });
});

describe("the unsent-PDF sweep", () => {
  it("removes the stored objects first, then forgets their records", async () => {
    const calls: string[] = [];
    const removed = await sweepUnsentProposalsWith({
      list: () => Promise.resolve(["a/original", "b/original"]),
      removeObjects: (paths) => {
        calls.push(`remove ${paths.join(",")}`);
        return Promise.resolve();
      },
      forget: (paths) => {
        calls.push(`forget ${paths.join(",")}`);
        return Promise.resolve(paths.length);
      },
    });
    expect(removed).toBe(2);
    expect(calls).toEqual(["remove a/original,b/original", "forget a/original,b/original"]);
  });

  it("keeps the records when the objects couldn't be removed", async () => {
    const calls: string[] = [];
    await expect(
      sweepUnsentProposalsWith({
        list: () => Promise.resolve(["a/original"]),
        removeObjects: () => Promise.reject(new Error("storage down")),
        forget: () => {
          calls.push("forget");
          return Promise.resolve(1);
        },
      }),
    ).rejects.toThrow("storage down");
    expect(calls).toEqual([]);
  });

  it("does nothing when nothing is left over", async () => {
    let touched = false;
    const removed = await sweepUnsentProposalsWith({
      list: () => Promise.resolve([]),
      removeObjects: () => {
        touched = true;
        return Promise.resolve();
      },
      forget: () => Promise.resolve(0),
    });
    expect({ removed, touched }).toEqual({ removed: 0, touched: false });
  });
});
