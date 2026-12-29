import { describe, expect, it, vi } from "vitest";
import {
  cancelSchema,
  contractDraftSchema,
  contractErrorFor,
  ContractError,
  executeContractWith,
  executeWaitingContractsWith,
  removeContractPdfWith,
  sendContractWith,
  signSchema,
  type ExecutePorts,
  type SendPorts,
  type StoredPdf,
} from "~/lib/contracts.server";
import { shapeContractView } from "~/lib/contracts";
import { UploadError } from "~/lib/files/upload.server";
import { rawContract } from "./support/contract-fixture";

const PDF: StoredPdf = { fileId: "f1", path: "f1/original", sha256: "a".repeat(64) };
const view = () => shapeContractView(rawContract());
const REQUESTS = [{ id: "r1", role: "homeowner" as const, name: "Dana Miller", email: "dana@example.test", linkKey: "b".repeat(64) }];

function sendPorts(fail: string[] = []) {
  const calls: string[] = [];
  const step = <T,>(name: string, value: T, shown = name): Promise<T> => {
    calls.push(shown);
    return fail.includes(name) ? Promise.reject(new Error(name)) : Promise.resolve(value);
  };
  const ports: SendPorts = {
    prepare: (id) => step("prepare", "rev1", `prepare ${id}`),
    load: (id) => step("load", { view: view(), templateNumber: 3 }, `load ${id}`),
    pdf: () => step("pdf", new Uint8Array([37])),
    store: () => step("store", PDF),
    finish: (id, pdf) => step("finish", REQUESTS, `finish ${id} ${pdf.fileId}`),
    discard: (id) => step("discard", undefined, `discard ${id}`),
    removePdf: (pdf) => step("removePdf", undefined, `removePdf ${pdf.fileId}`),
  };
  return { ports, calls };
}

describe("sending a contract", () => {
  it("prepares, draws, stores and finishes, and cleans up nothing when it all works", async () => {
    const { ports, calls } = sendPorts();
    expect(await sendContractWith(ports, "c1")).toEqual({ revisionId: "rev1", requests: REQUESTS });
    expect(calls).toEqual(["prepare c1", "load rev1", "pdf", "store", "finish rev1 f1"]);
  });
  it.each([
    ["load", ["discard rev1"]],
    ["pdf", ["discard rev1"]],
    ["store", ["discard rev1"]],
    ["finish", ["discard rev1", "removePdf f1"]],
  ])("when %s fails: discards the revision, removes a stored PDF, and reports the failure", async (step, cleanup) => {
    const { ports, calls } = sendPorts([step]);
    await expect(sendContractWith(ports, "c1")).rejects.toThrow(step);
    expect(calls.slice(-cleanup.length)).toEqual(cleanup);
  });
  it("says nothing was sent when the PDF can't be stored, and logs why", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const { ports, calls } = sendPorts();
      const failure = new UploadError("storage_failed", "The file couldn't be stored. Please try again.", new Error("storage is down"));
      ports.store = () => Promise.reject(failure);
      const error: unknown = await sendContractWith(ports, "c1").catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ContractError);
      expect(error).toHaveProperty("message", "The contract couldn't be sent. Your draft is saved: try again.");
      expect(calls.at(-1)).toBe("discard rev1");
      expect(log).toHaveBeenCalledWith("Contract revision rev1 couldn't be sent.", failure);
    } finally {
      log.mockRestore();
    }
  });
  it("a refusal from prepare leaves nothing to clean up", async () => {
    const { ports, calls } = sendPorts(["prepare"]);
    await expect(sendContractWith(ports, "c1")).rejects.toThrow("prepare");
    expect(calls).toEqual(["prepare c1"]);
  });
  it("keeps the PDF when the revision can't be discarded: it may have been sent", async () => {
    const { ports, calls } = sendPorts(["finish", "discard"]);
    await expect(sendContractWith(ports, "c1")).rejects.toBeInstanceOf(AggregateError);
    expect(calls).not.toContain("removePdf f1");
  });
});

function executePorts(opts: { fail?: string[]; done?: boolean; first?: boolean } = {}) {
  const calls: string[] = [];
  const failing = new Set(opts.fail ?? []);
  const step = <T,>(name: string, value: T): Promise<T> => {
    calls.push(name);
    return failing.has(name) ? Promise.reject(new Error(name)) : Promise.resolve(value);
  };
  const ports: ExecutePorts = {
    load: () => step("load", opts.done === true ? null : { view: view(), templateNumber: 3, signers: [] }),
    pdf: () => step("pdf", new Uint8Array([37])),
    store: () => step("store", PDF),
    finish: () => step("finish", opts.first ?? true),
    removePdf: () => step("removePdf", undefined),
  };
  return { ports, calls, failing };
}

describe("executing a signed contract", () => {
  it("draws, stores and records the executed PDF", async () => {
    const { ports, calls } = executePorts();
    expect(await executeContractWith(ports, "rev1")).toBe(true);
    expect(calls).toEqual(["load", "pdf", "store", "finish"]);
  });
  it.each(["load", "pdf", "store"])("leaves it signed when %s fails, and a retry succeeds", async (step) => {
    const { ports, calls, failing } = executePorts({ fail: [step] });
    await expect(executeContractWith(ports, "rev1")).rejects.toThrow(step);
    expect(calls).not.toContain("finish");
    failing.clear();
    expect(await executeContractWith(ports, "rev1")).toBe(true);
  });
  it("removes its PDF when recording it fails", async () => {
    const { ports, calls } = executePorts({ fail: ["finish"] });
    await expect(executeContractWith(ports, "rev1")).rejects.toThrow("finish");
    expect(calls.at(-1)).toBe("removePdf");
  });
  it("does nothing for one already executed", async () => {
    const { ports, calls } = executePorts({ done: true });
    expect(await executeContractWith(ports, "rev1")).toBe(false);
    expect(calls).toEqual(["load"]);
  });
  it("removes its spare PDF when someone else finished first", async () => {
    const { ports, calls } = executePorts({ first: false });
    expect(await executeContractWith(ports, "rev1")).toBe(false);
    expect(calls.at(-1)).toBe("removePdf");
  });
  it("one that fails never holds up the next", async () => {
    const tried: string[] = [];
    const result = await executeWaitingContractsWith(
      () => Promise.resolve(["a", "b", "c"]),
      (id) => {
        tried.push(id);
        return id === "a" ? Promise.reject(new Error("no")) : Promise.resolve(id === "b");
      },
      () => undefined,
    );
    expect(tried).toEqual(["a", "b", "c"]);
    expect(result).toEqual({ executed: 1, failed: 1 });
  });
});

describe("removing a contract PDF", () => {
  function ports(inUse: boolean) {
    const calls: string[] = [];
    return {
      calls,
      ports: {
        inUse: () => Promise.resolve(inUse),
        removeObject: () => (calls.push("object"), Promise.resolve()),
        forget: () => (calls.push("record"), Promise.resolve()),
      },
    };
  }
  it("takes the stored file, then its record", async () => {
    const { ports: p, calls } = ports(false);
    await removeContractPdfWith(p, PDF);
    expect(calls).toEqual(["object", "record"]);
  });
  it("never touches one a contract holds", async () => {
    const { ports: p, calls } = ports(true);
    await removeContractPdfWith(p, PDF);
    expect(calls).toEqual([]);
  });
});

const ID = "11111111-1111-4111-8111-111111111111";
const row = { name: " Deposit ", amountCents: 100, dueKind: "on_signing", dueOn: null, stage: null };
const draft = { source: null, schedule: [row], startOn: "2027-02-08", finishOn: null, signers: [{ name: " Dana Miller ", email: " Dana@Example.test " }], includeInsurance: true, tradePartnerIds: [ID] };
const parseDraft = (over: Record<string, unknown> = {}) => contractDraftSchema.safeParse(JSON.stringify({ ...draft, ...over }));

describe("contract forms", () => {
  it("tidies a draft and gives it Postgres's names", () => {
    expect(contractDraftSchema.parse(JSON.stringify(draft))).toEqual({
      source: null,
      schedule: [{ name: "Deposit", amount_cents: 100, due_kind: "on_signing", due_on: null, stage: null }],
      start_on: "2027-02-08",
      finish_on: null,
      signers: [{ name: "Dana Miller", email: "dana@example.test" }],
      include_insurance: true,
      trade_partner_ids: [ID],
    });
    expect(parseDraft({ source: { version: ID, picks: { [ID]: ID } } }).success).toBe(true);
  });
  it("keeps only what each kind of due date uses", () => {
    const kept = contractDraftSchema.parse(JSON.stringify({ ...draft, schedule: [{ ...row, dueOn: "2027-01-01", stage: "x" }, { ...row, dueKind: "at_stage", dueOn: "2027-01-01", stage: " Tile set " }] }));
    expect(kept.schedule.map((r) => [r.due_on, r.stage])).toEqual([[null, null], [null, "Tile set"]]);
  });
  it("lets an unfinished draft be saved", () => {
    expect(parseDraft({ schedule: [{ ...row, name: "", amountCents: 0 }], signers: [{ name: "", email: "" }], startOn: null }).success).toBe(true);
  });
  it("refuses what no contract can hold", () => {
    expect(parseDraft({ schedule: Array.from({ length: 21 }, () => row) }).success).toBe(false);
    expect(parseDraft({ schedule: [{ ...row, name: "x".repeat(121) }] }).success).toBe(false);
    expect(parseDraft({ schedule: [{ ...row, amountCents: -1 }] }).success).toBe(false);
    expect(parseDraft({ schedule: [{ ...row, amountCents: 1.5 }] }).success).toBe(false);
    expect(parseDraft({ schedule: [{ ...row, dueKind: "someday" }] }).success).toBe(false);
    expect(parseDraft({ schedule: [{ ...row, dueKind: "at_stage", stage: "x".repeat(121) }] }).success).toBe(false);
    expect(parseDraft({ signers: Array.from({ length: 5 }, () => ({ name: "A", email: "a@b.co" })) }).success).toBe(false);
    expect(parseDraft({ signers: [{ name: "A", email: "not an email" }] }).success).toBe(false);
    expect(parseDraft({ startOn: "soon" }).success).toBe(false);
    expect(parseDraft({ tradePartnerIds: ["x"] }).success).toBe(false);
    expect(contractDraftSchema.safeParse("not json").success).toBe(false);
  });
  const sign = { sha256: "a".repeat(64), method: "typed", typedName: " Dana Miller ", drawing: "", initials: '{"k":" dm "}', agreed: "on" };
  it("reads a typed and a drawn signature", () => {
    expect(signSchema.parse(sign)).toEqual({ sha256: "a".repeat(64), method: "typed", typedName: "Dana Miller", drawing: null, initials: { k: "DM" } });
    expect(signSchema.parse({ ...sign, method: "drawn", drawing: "M1 1L30 20" })).toMatchObject({ method: "drawn", drawing: "M1 1L30 20" });
  });
  it.each([
    ["not agreed", { agreed: undefined }, "Tick the box"],
    ["no name", { typedName: " " }, "Type your full name"],
    ["a name too long", { typedName: "x".repeat(121) }, "Type your full name"],
    ["five initials", { initials: '{"k":"ABCDE"}' }, "Initial every marked section"],
    ["initials that aren't letters", { initials: '{"k":"D1"}' }, "Initial every marked section"],
    ["an empty drawing", { method: "drawn", drawing: "" }, "Draw your signature"],
    ["a dot", { method: "drawn", drawing: "M5 5L5 5" }, "Draw your signature"],
    ["a drawing nobody can read", { method: "drawn", drawing: "zzz" }, "Draw your signature"],
    ["an oversized drawing", { method: "drawn", drawing: `M1 1${"L2 2".repeat(5000)}L9 9` }, "Draw your signature"],
    ["a bad fingerprint", { sha256: "abc" }, "Reload the page"],
  ])("refuses %s", (_what, over, message) => {
    const parsed = signSchema.safeParse({ ...sign, ...over });
    expect(parsed.success ? "" : parsed.error.issues[0]?.message).toContain(message);
  });
  it("needs who agreed and why to cancel", () => {
    expect(cancelSchema.parse({ agreedBy: " Dana ", reason: " Selling ", settlement: "" })).toEqual({ agreedBy: "Dana", reason: "Selling", settlement: null });
    expect(cancelSchema.safeParse({ agreedBy: "", reason: "x" }).success).toBe(false);
    expect(cancelSchema.safeParse({ agreedBy: "x", reason: "x".repeat(501) }).success).toBe(false);
    expect(cancelSchema.safeParse({ agreedBy: "x", reason: "x", settlement: "x".repeat(2001) }).success).toBe(false);
  });
  it("words database refusals for people and hides the rest", () => {
    expect(contractErrorFor({ code: "22023", message: "$0.01 left to schedule." })).toEqual(new ContractError("$0.01 left to schedule."));
    expect(contractErrorFor({ code: "P0002", message: "Contract not found" }).message).toBe("That contract no longer exists. Reload the page.");
    expect(contractErrorFor({ code: "XX000", message: "secret detail" }).message).toBe("Nothing was saved. Try again.");
  });
});
