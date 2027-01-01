import { useEffect, useRef, useState } from "react";
import { removeMessageFile, uploadMessageFile } from "~/lib/files/message-upload.client";
import { MESSAGE_FILES_MAX } from "~/lib/messages";

export type PickedFile = {
  key: string;
  name: string;
  kind: "photo" | "pdf";
  /** A picture of a photo, from the phone itself. */
  preview: string | null;
  state: { at: "waiting" } | { at: "sending"; percent: number } | { at: "done"; fileId: string } | { at: "failed" } | { at: "refused" };
};

/**
 * The files picked for a message. They go up one after another, as lead photos do, while the message is being written;
 * one that fails never stops the rest. Taken off, or left behind unsent, they come off the server too.
 */
export function useMessageFiles() {
  const [files, setFiles] = useState<PickedFile[]>([]);
  const held = useRef(new Map<string, { file: File; preview: string | null }>());
  const queue = useRef<string[]>([]);
  const current = useRef<{ key: string; stop: AbortController } | null>(null);

  useEffect(() => {
    const all = held.current;
    return () => {
      queue.current = [];
      current.current?.stop.abort();
      for (const { preview } of all.values()) if (preview !== null) URL.revokeObjectURL(preview);
      all.clear();
    };
  }, []);

  const mark = (key: string, state: PickedFile["state"]) => {
    setFiles((was) => was.map((f) => (f.key === key ? { ...f, state } : f)));
  };

  async function work() {
    if (current.current !== null) return;
    for (let key = queue.current.shift(); key !== undefined; key = queue.current.shift()) {
      const one = held.current.get(key);
      if (one === undefined) continue;
      const mine = key;
      const stop = new AbortController();
      current.current = { key, stop };
      mark(key, { at: "sending", percent: 0 });
      const outcome = await uploadMessageFile(one.file, (percent) => { mark(mine, { at: "sending", percent }); }, stop.signal);
      current.current = null;
      if (!held.current.has(key)) {
        if (outcome.ok) removeMessageFile(outcome.fileId);
        continue;
      }
      mark(key, outcome.ok ? { at: "done", fileId: outcome.fileId } : { at: outcome.final ? "refused" : "failed" });
    }
  }

  /** Forgets a file here, and stops it if it is on its way. */
  function forget(key: string): void {
    const preview = held.current.get(key)?.preview ?? null;
    if (preview !== null) URL.revokeObjectURL(preview);
    held.current.delete(key);
    queue.current = queue.current.filter((k) => k !== key);
    if (current.current?.key === key) current.current.stop.abort();
  }

  return {
    files,
    /** How many of those picked didn't fit. */
    add: (picked: readonly File[]): number => {
      const room = Math.max(0, MESSAGE_FILES_MAX - files.length);
      const taken = picked.slice(0, room).map((file): PickedFile => {
        const key = crypto.randomUUID();
        const photo = file.type !== "application/pdf";
        const preview = photo && file.type.startsWith("image/") ? URL.createObjectURL(file) : null;
        held.current.set(key, { file, preview });
        queue.current.push(key);
        return { key, name: file.name, kind: photo ? "photo" : "pdf", preview, state: { at: "waiting" } };
      });
      setFiles((was) => [...was, ...taken]);
      void work();
      return picked.length - taken.length;
    },
    retry: (key: string) => {
      mark(key, { at: "waiting" });
      queue.current.push(key);
      void work();
    },
    takeOff: (key: string) => {
      const file = files.find((f) => f.key === key);
      if (file?.state.at === "done") removeMessageFile(file.state.fileId);
      forget(key);
      setFiles((was) => was.filter((f) => f.key !== key));
    },
    /** After sending: the message has them now. */
    clear: () => {
      for (const f of files) forget(f.key);
      setFiles([]);
    },
  };
}
