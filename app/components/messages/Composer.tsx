import { useEffect, useId, useRef, useState } from "react";
import { TapButton } from "~/components/ui/tap-button";
import type { Draft, SendResult } from "~/lib/conversation-watch";
import { charCount } from "~/lib/jobs";
import { MESSAGE_FILE_TYPES, MESSAGE_MAX, ownerNames, writeTo, type Conversation, type Viewer } from "~/lib/messages";
import { usePageRunning } from "~/lib/page-running";
import { type PickedFile, useMessageFiles } from "~/lib/use-message-files";
import { cn } from "~/lib/utils";
import { SIZES, type Tone } from "./tone";

const keep = (key: string, text: string) => {
  try {
    if (text === "") window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, text);
  } catch {
    // Private browsing can refuse it: the words are still on the screen.
  }
};
const kept = (key: string): string => {
  try {
    return window.sessionStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
};

type Problem = { text: string; again: boolean; signIn?: boolean };

/**
 * The writing box: who it is to, the words, the files and Send. What was typed stays until the server says it is saved,
 * and survives leaving the page in this tab (`draftKey`, which names the person, so nobody else signing in finds it).
 */
export function Composer({ page, viewer, tone, draftKey, send, onSending }: { page: Conversation; viewer: Viewer; tone: Tone; draftKey: string; send: (draft: Draft) => Promise<SendResult>; onSending: (sending: boolean) => void }) {
  const running = usePageRunning();
  const size = SIZES[tone];
  const box = useId();
  const picker = useRef<HTMLInputElement>(null);
  const [id, setId] = useState<string>(() => crypto.randomUUID());
  const [text, setText] = useState("");
  const [owner, setOwner] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const { files, add, retry, takeOff, clear } = useMessageFiles();

  useEffect(() => {
    setText(kept(draftKey));
  }, [draftKey]);

  const names = ownerNames(page.owners);
  const picked = page.owners.findIndex((o) => o.id === owner);
  const pickedName = picked === -1 ? null : (names[picked] ?? null);
  const label = writeTo(page, viewer, pickedName);
  const uploading = files.some((f) => f.state.at === "waiting" || f.state.at === "sending");
  const stuck = files.some((f) => f.state.at === "failed" || f.state.at === "refused");

  const write = (next: string) => {
    setText(next);
    keep(draftKey, next);
  };

  async function submit() {
    if (sending || uploading || stuck) return;
    const ready = files.flatMap((f) => (f.state.at === "done" ? [f.state.fileId] : []));
    if (text.trim() === "" && ready.length === 0) {
      setProblem({ text: "Write something or add a file.", again: false });
      return;
    }
    if (charCount(text.trim()) > MESSAGE_MAX) {
      setProblem({ text: "A message can be up to 4,000 characters.", again: false });
      return;
    }
    setSending(true);
    onSending(true);
    setProblem(null);
    const result = await send({ id, body: text, files: ready, forOwner: pickedName === null ? null : owner });
    setSending(false);
    onSending(false);
    switch (result.kind) {
      case "sent":
        write("");
        clear();
        setId(crypto.randomUUID());
        return;
      case "earlier":
        // The first try had got through. Its files went with it; the changed words stay, as a message of their own.
        clear();
        setId(crypto.randomUUID());
        setProblem({ text: "Your first version had already sent. It’s above. What you changed is still here.", again: false });
        return;
      case "signed-out":
        setProblem({ text: "You’re signed out. Your message is still here.", again: false, signIn: true });
        return;
      case "refused":
        setProblem({ text: result.message, again: false });
        return;
      case "failed":
        setProblem({ text: "Your message didn’t send. It’s still here.", again: true });
    }
  }

  return (
    <form
      className="flex flex-col gap-2.5 border-t border-line-strong px-4 pt-3.5 pb-4 lg:in-data-wide:px-8 lg:in-data-wide:pb-6 in-data-[theme=daylight]:border-line/25"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {page.owners.length > 0 && (
        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
          <legend className="sr-only">Who is this to?</legend>
          <div className="flex flex-wrap items-center gap-2">
            <span aria-hidden="true" className="pr-0.5 text-[15px] text-ink-muted">
              To
            </span>
            {[{ id: null, name: "The office" }, ...page.owners.map((o, i) => ({ id: o.id, name: names[i] ?? o.name }))].map((choice) => (
              <label
                key={choice.id ?? "office"}
                className="flex min-h-[46px] flex-1 items-center justify-center border border-line-strong px-3 text-base font-medium text-ink has-checked:bg-accent has-checked:font-semibold has-checked:text-accent-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand in-data-[theme=daylight]:border-accent in-data-[theme=daylight]:has-checked:border-brand in-data-[theme=daylight]:has-checked:bg-brand in-data-[theme=daylight]:has-checked:text-brand-ink"
              >
                <input type="radio" name={`${box}-to`} className="sr-only" checked={choice.id === (picked === -1 ? null : owner)} disabled={!running || sending} onChange={() => { setOwner(choice.id); }} />
                {choice.name}
              </label>
            ))}
          </div>
          {pickedName !== null && <p className="m-0 text-sm text-ink-muted">{pickedName} and the office will see this.</p>}
        </fieldset>
      )}
      <label htmlFor={box} className="sr-only">
        {label}
      </label>
      <textarea
        id={box}
        rows={2}
        value={text}
        placeholder={label}
        readOnly={!running || sending}
        onChange={(event) => { write(event.target.value); }}
        className={cn(
          "field-sizing-content max-h-52 w-full resize-none border border-line-strong bg-surface px-3 py-3 text-ink placeholder:text-ink-muted placeholder:opacity-100 in-data-[theme=daylight]:border-accent",
          size.box,
          problem?.again === true && "border-danger in-data-[theme=daylight]:border-danger",
        )}
      />
      {files.length > 0 && <FileList files={files} uploading={uploading} onRetry={retry} onTakeOff={takeOff} locked={sending} />}
      {problem !== null && (
        <div role="alert" className="flex flex-col items-start gap-2.5">
          <p className="m-0 text-[15px] leading-[1.45] text-danger">{problem.text}</p>
          {problem.again && (
            <button type="submit" className="message-cut min-h-12 bg-accent px-4 text-[15px] font-semibold text-accent-ink in-data-[theme=daylight]:bg-brand in-data-[theme=daylight]:text-brand-ink">
              Try again
            </button>
          )}
          {problem.signIn === true && (
            <a href="" className="inline-flex min-h-11 items-center font-semibold text-ink underline decoration-accent underline-offset-4">
              Sign in
            </a>
          )}
        </div>
      )}
      <div className="flex justify-between gap-2.5">
        <input
          ref={picker}
          type="file"
          multiple
          accept={MESSAGE_FILE_TYPES.join(",")}
          className="hidden"
          aria-label="Photos or PDFs"
          tabIndex={-1}
          onChange={(event) => {
            const over = add([...(event.target.files ?? [])]);
            event.target.value = "";
            setProblem(over > 0 ? { text: "A message can have up to 10 files. Send these, then add the rest.", again: false } : null);
          }}
        />
        <TapButton className={cn("flex items-center gap-2 border border-line-strong px-3.5 text-ink in-data-[theme=daylight]:border-accent", size.attach)} disabled={sending} onClick={() => picker.current?.click()}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-5.5 shrink-0 text-accent">
            <path d="M4 8h3.5L9 5.5h6L16.5 8H20v11.5H4z" />
            <circle cx="12" cy="13.5" r="3.4" />
          </svg>
          Photo or PDF
        </TapButton>
        {/* After a send that didn't go through, Try again above is the one way to send it. */}
        {problem?.again !== true && (
          <button
            type="submit"
            disabled={!running || sending || uploading || stuck}
            className={cn("bg-accent font-semibold text-accent-ink disabled:opacity-50 in-data-[theme=daylight]:bg-brand in-data-[theme=daylight]:text-brand-ink", size.send)}
          >
            {sending ? "Sending…" : "Send"}
          </button>
        )}
      </div>
    </form>
  );
}

function FileList({ files, uploading, onRetry, onTakeOff, locked }: { files: PickedFile[]; uploading: boolean; onRetry: (key: string) => void; onTakeOff: (key: string) => void; locked: boolean }) {
  let photos = 0;
  return (
    <div className="flex flex-col gap-3 border border-line-strong p-3 in-data-[theme=daylight]:border-accent">
      <ul className="m-0 flex list-none flex-col gap-3 p-0" aria-label="Files">
        {files.map((f) => {
          const name = f.kind === "photo" ? `Photo ${String(++photos)}` : f.name;
          const percent = f.state.at === "done" ? 100 : f.state.at === "sending" ? f.state.percent : 0;
          return (
            <li key={f.key} className="flex items-center gap-3">
              {f.preview !== null && <img src={f.preview} alt="" className="h-10 w-[62px] shrink-0 object-cover" />}
              {f.state.at === "refused" || f.state.at === "failed" ? (
                <div role="alert" className="flex min-w-0 flex-1 flex-col items-start gap-2">
                  <p className="m-0 text-[15px] leading-[1.45] text-danger [overflow-wrap:anywhere]">
                    {f.state.at === "refused" ? `${f.name} can’t be sent. Use a photo or a PDF, up to 25 MB.` : `${name} didn’t upload. Check your signal, then try again.`}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {f.state.at === "failed" && (
                      <TapButton className="min-h-12 border border-accent px-4 text-[15px] font-semibold text-ink" onClick={() => { onRetry(f.key); }}>
                        Try again
                      </TapButton>
                    )}
                    <TapButton className="min-h-12 border border-accent px-4 text-[15px] font-medium text-ink" onClick={() => { onTakeOff(f.key); }}>
                      Take it off
                    </TapButton>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <p className="m-0 flex justify-between gap-3 text-sm text-ink">
                      <span className="truncate">{name}</span>
                      <span className="tabular shrink-0 font-hud text-ink-muted">{f.state.at === "done" ? "Done" : f.state.at === "waiting" ? "Waiting" : `${String(percent)}%`}</span>
                    </p>
                    <div className="h-[5px] bg-ink/15">
                      <div className="h-full bg-accent" style={{ width: `${String(percent)}%` }} />
                    </div>
                  </div>
                  <TapButton aria-label={`Take off ${name}`} disabled={locked} className="flex size-11 shrink-0 items-center justify-center text-ink" onClick={() => { onTakeOff(f.key); }}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true" className="size-5">
                      <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                  </TapButton>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {uploading && <p className="m-0 text-[15px] leading-normal text-ink-muted">Keep this screen open until they’re in.</p>}
    </div>
  );
}
