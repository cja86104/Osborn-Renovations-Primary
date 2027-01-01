// Photos and PDFs for messages (Phase 6A spec §8, §12): the server's own steps, on rows and files in memory.
import { createHash } from "node:crypto";
import sharp from "sharp";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { discardMessageUpload, finishMessageUpload, messageUploadSchema, removeMessageFiles, startMessageUpload } from "~/lib/files/message-upload.server";
import { unsendMessage } from "~/lib/messages.server";
import { fakeSupabase, PostgresRefusal, type FakeSupabase } from "./support/supabase-http";

const ME = "00000000-0000-4000-8000-000000000001";
const FILE = "8d7a3c1e-2f4b-4c6d-9e8f-0a1b2c3d4e5f";
const MESSAGE = "1c0f6a52-7f0e-4f0e-8a53-6a0f3c1d2e3f";
const PDF = Buffer.from("%PDF-1.7\nnot much of one");
let photo: Buffer;

beforeAll(async () => {
  photo = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#8a6d3b" } }).jpeg().withExif({ IFD3: { GPSLatitude: "40/1 12/1 0/1" } }).toBuffer();
});

function uploaded(bytes: Buffer, mime: string, change: Record<string, unknown> = {}): FakeSupabase {
  return {
    tables: {
      files: [{ id: FILE, path: `${FILE}/original`, status: "pending", audience: "message", derivative_of: null, uploaded_by: ME, mime_type: mime, byte_size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"), ...change }],
      message_files: [{ file_id: FILE, uploaded_by: ME, message_id: null }],
    },
    rpc: {},
    storage: { [`private-files/${FILE}/original`]: bytes },
  };
}
const ctx = (state: FakeSupabase, id = ME) => ({ supabase: fakeSupabase(state), user: { id, email: "", role: "homeowner" as const, displayName: "Dana", subCompanyId: null } });
const finish = (state: FakeSupabase, id = ME) => finishMessageUpload(ctx(state, id), fakeSupabase(state), FILE);

describe("finishing an upload", () => {
  it("a photo gets its two location-free copies and all three are ready at once", async () => {
    const state = uploaded(photo, "image/jpeg");
    await finish(state);
    expect(state.tables.files?.map((f) => [f.variant ?? "original", f.status, f.audience, f.uploaded_by])).toEqual([
      ["original", "ready", "message", ME],
      ["w1600", "ready", "message", ME],
      ["w400", "ready", "message", ME],
    ]);
    expect(Object.keys(state.storage)).toHaveLength(3);
    for (const [path, bytes] of Object.entries(state.storage)) if (!path.endsWith("original")) expect((await sharp(bytes).metadata()).exif).toBeUndefined();
  });
  it("a PDF gets none, and finishing twice is the same answer", async () => {
    const state = uploaded(PDF, "application/pdf");
    await finish(state);
    await finish(state);
    expect(state.tables.files).toHaveLength(1);
    expect(state.tables.files?.[0]?.status).toBe("ready");
  });
  it("bytes that don't match are refused and removed", async () => {
    for (const change of [{ sha256: "0".repeat(64) }, { byte_size: 1 }]) {
      const state = uploaded(photo, "image/jpeg", change);
      await expect(finish(state)).rejects.toThrow("didn't upload completely");
      expect([state.tables.files, Object.keys(state.storage)]).toEqual([[], []]);
    }
  });
  it("a PDF named .jpg is refused, and so is a photo that can't be opened", async () => {
    const named = uploaded(PDF, "image/jpeg");
    await expect(finish(named)).rejects.toThrow("Use a photo or a PDF");
    expect(named.tables.files).toEqual([]);
    const big = await sharp({ create: { width: 400, height: 400, channels: 3, background: "#888888", noise: { type: "gaussian", mean: 128, sigma: 60 } } }).jpeg().toBuffer();
    const cut = uploaded(big.subarray(0, big.length / 2), "image/jpeg");
    await expect(finish(cut)).rejects.toThrow("can't be opened");
    expect([cut.tables.files, Object.keys(cut.storage)]).toEqual([[], []]);
  });
  it("a failure part-way leaves nothing ready and no copies, and trying again works", async () => {
    for (const breaks of [
      { method: "POST", at: (path: string, body: Record<string, unknown> | null) => path === "/rest/v1/files" && body?.variant === "w400" },
      { method: "POST", at: (path: string) => path.startsWith("/storage/") && path.endsWith("w400") },
      { method: "PATCH", at: () => true },
    ]) {
      const state = uploaded(photo, "image/jpeg");
      state.before = ({ method, path, body }) => {
        if (method === breaks.method && breaks.at(path, body)) throw new PostgresRefusal("58000", "no");
      };
      await expect(finish(state)).rejects.toThrow("couldn't be stored");
      expect(state.tables.files?.map((f) => f.status)).toEqual(["pending"]);
      expect(Object.keys(state.storage)).toEqual([`private-files/${FILE}/original`]);
      delete state.before;
      await finish(state);
      expect(state.tables.files?.map((f) => f.status)).toEqual(["ready", "ready", "ready"]);
    }
  });
  it("another finish under way is said, not failed, and nothing of the other's is removed", async () => {
    const state = uploaded(photo, "image/jpeg");
    state.before = ({ method, path }) => {
      if (method === "POST" && path === "/rest/v1/files") throw new PostgresRefusal("23505", "one each");
    };
    await expect(finish(state)).rejects.toMatchObject({ code: "in_progress" });
    expect(state.tables.files).toHaveLength(1);
  });
  it("someone else's, a copy, or any other kind of file isn't theirs to finish", async () => {
    await expect(finish(uploaded(photo, "image/jpeg"), crypto.randomUUID())).rejects.toThrow("isn't yours");
    await expect(finish(uploaded(photo, "image/jpeg", { audience: "office" }))).rejects.toThrow("isn't yours");
    await expect(finish(uploaded(photo, "image/jpeg", { derivative_of: MESSAGE }))).rejects.toThrow("isn't yours");
  });
});

describe("starting one", () => {
  const input = { mimeType: "image/png", byteSize: 10, sha256: "a".repeat(64), name: "porch.png" };
  it("takes a photo or a PDF up to 25 MB, with a name", () => {
    expect(messageUploadSchema.safeParse({ ...input, byteSize: 25 * 1024 * 1024 }).success).toBe(true);
    expect(messageUploadSchema.safeParse({ ...input, mimeType: "application/pdf" }).success).toBe(true);
    for (const bad of [{ byteSize: 25 * 1024 * 1024 + 1 }, { byteSize: 0 }, { mimeType: "video/quicktime" }, { sha256: "x" }, { name: "  " }]) expect(messageUploadSchema.safeParse({ ...input, ...bad }).success).toBe(false);
  });
  it("too many waiting is said in words", async () => {
    const state: FakeSupabase = { tables: {}, storage: {}, rpc: { start_message_upload: () => { throw new PostgresRefusal("54000", "x"); } } };
    await expect(startMessageUpload(ctx(state), messageUploadSchema.parse(input))).rejects.toThrow("Too many files are waiting");
  });
});

describe("taking files away", () => {
  const withCopy = (messageId: string | null) => {
    const state = uploaded(photo, "image/jpeg", { status: "ready" });
    state.tables.files?.push({ id: "copy", path: "copy/w400", derivative_of: FILE });
    state.tables.message_files = [{ file_id: FILE, uploaded_by: ME, message_id: messageId }];
    state.storage["private-files/copy/w400"] = photo;
    return state;
  };
  it("one taken off before sending goes, copies too; one in a message, or someone else's, stays", async () => {
    const mine = withCopy(null);
    await discardMessageUpload(ctx(mine), fakeSupabase(mine), FILE);
    expect([mine.tables.files?.filter((f) => f.id === FILE), mine.storage, mine.tables.message_files]).toEqual([[], {}, []]);
    for (const [state, who] of [[withCopy(MESSAGE), ME], [withCopy(null), MESSAGE]] as const) {
      await discardMessageUpload(ctx(state, who), fakeSupabase(state), FILE);
      expect([state.tables.files?.length, Object.keys(state.storage).length, state.tables.message_files?.length]).toEqual([2, 2, 1]);
    }
  });
  it("the sweep's removal takes unsent files and never one in a message, even one sent as it ran", async () => {
    const state = withCopy(null);
    expect(await removeMessageFiles(fakeSupabase(state), [FILE])).toBe(1);
    expect(state.storage).toEqual({});
    const sent = withCopy(MESSAGE);
    expect(await removeMessageFiles(fakeSupabase(sent), [FILE])).toBe(0);
    expect(Object.keys(sent.storage)).toHaveLength(2);
  });
  it("unsending removes the message's stored files; a refused one removes nothing; a failed removal still unsends", async () => {
    const unsend = (state: FakeSupabase, answer: unknown) => {
      state.rpc.unsend_message = () => {
        if ((answer as { ok: boolean }).ok) state.tables.message_files = [];
        return answer;
      };
      return unsendMessage(ctx(state), fakeSupabase(state), MESSAGE);
    };
    const gone = withCopy(MESSAGE);
    expect(await unsend(gone, { ok: true })).toEqual({ ok: true });
    expect(gone.storage).toEqual({});
    const late = withCopy(MESSAGE);
    expect(await unsend(late, { ok: false, reason: "too_late" })).toMatchObject({ ok: false, reason: "too_late" });
    expect(Object.keys(late.storage)).toHaveLength(2);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const stuck = withCopy(MESSAGE);
    stuck.before = ({ path, method }) => {
      if (path.startsWith("/storage/") && method === "DELETE") throw new PostgresRefusal("500", "storage is down");
    };
    expect(await unsend(stuck, { ok: true })).toEqual({ ok: true });
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});
