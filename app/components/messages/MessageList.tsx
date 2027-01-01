import { useEffect, useState } from "react";
import { TapButton } from "~/components/ui/tap-button";
import { secondsLeftAt } from "~/lib/conversation-watch";
import { charCount } from "~/lib/jobs";
import { authorLabel, clockLabel, forTag, dayLabel, leftLabel, MESSAGE_MAX, sizeLabel, type Message, type MessageFile } from "~/lib/messages";
import { cn } from "~/lib/utils";
import { SIZES, type Tone } from "./tone";

const QUIET_LINK = "min-h-11 px-2.5 font-semibold text-ink underline decoration-accent underline-offset-4 in-data-[theme=command]:text-accent";
const fileUrl = (id: string) => `/api/files/${id}/url?open=1`;

type Changes = { edit: (id: string, body: string) => Promise<string | null>; unsend: (id: string) => Promise<string | null> };

/**
 * A conversation's messages by day, oldest first: a log, so a new one is read out. `office`: it is the office looking,
 * which sees who a message was written to; `oneSide`: everyone in the office is on the reader's side.
 */
export function MessageList({ messages, pageAt, now, timeZone, tone, label, changes, office = false, oneSide = false }: { messages: Message[]; pageAt: number; now: Date; timeZone: string; tone: Tone; label: string; changes: Changes; office?: boolean; oneSide?: boolean }) {
  const days: { day: string; messages: Message[] }[] = [];
  for (const m of messages) {
    const day = dayLabel(m.sentAt, now, timeZone);
    const open = days.at(-1);
    if (open?.day === day) open.messages.push(m);
    else days.push({ day, messages: [m] });
  }
  return (
    <div role="log" aria-label={label} className="flex flex-col gap-4.5">
      {days.map((d) => (
        <div key={d.day} className="flex flex-col gap-4.5">
          <p className="hud m-0 self-center text-[11px] text-ink-muted">{d.day}</p>
          {d.messages.map((m) =>
            m.unsent ? (
              <p key={m.id} className="m-0 border border-dashed border-line-strong px-4 py-3 text-[15px] text-ink-muted [overflow-wrap:anywhere]">
                {m.mine ? "You" : m.author} unsent a message
              </p>
            ) : (
              <OneMessage key={m.id} message={m} pageAt={pageAt} timeZone={timeZone} tone={tone} changes={changes} ours={m.mine || (oneSide && m.fromOffice)} forWho={office && m.forOwner !== null ? forTag([{ id: m.id, name: m.forOwner }]) : null} />
            ),
          )}
        </div>
      ))}
    </div>
  );
}

function OneMessage({ message: m, pageAt, timeZone, tone, changes, ours, forWho }: { message: Message; pageAt: number; timeZone: string; tone: Tone; changes: Changes; ours: boolean; forWho: string | null }) {
  const [editing, setEditing] = useState(false);
  const size = SIZES[tone];
  const inside = editing ? (
    <EditBox message={m} tone={tone} onSave={(body) => changes.edit(m.id, body)} onClose={() => { setEditing(false); }} />
  ) : (
    <>
      <Files message={m} />
      {m.body !== null && <p className="m-0 whitespace-pre-line [overflow-wrap:anywhere]">{m.body}</p>}
    </>
  );
  const padding = cn("flex flex-col gap-2.5 px-4 py-3", size.body);
  return (
    <article className={cn("flex max-w-[86%] flex-col gap-1.5 lg:in-data-wide:max-w-[72%]", ours ? "items-end self-end" : "items-start self-start", editing && "w-full")}>
      {forWho !== null && <span className="hud bg-accent px-1.5 py-1 text-[10px] leading-none font-semibold whitespace-nowrap text-accent-ink">{forWho}</span>}
      <p className={cn("m-0 text-ink-muted", size.name)}>
        <b className={cn("font-semibold text-ink", ours && "in-data-[theme=command]:text-accent")}>{authorLabel(m)}</b> · <span className="tabular font-hud">{clockLabel(new Date(m.sentAt), timeZone)}</span>
      </p>
      {!ours ? (
        <div className={cn("max-w-full border border-line bg-surface in-data-[theme=daylight]:border-line/25", padding)}>{inside}</div>
      ) : tone === "daylight" ? (
        <div className={cn("panel-cut max-w-full bg-brand text-brand-ink [--color-accent:var(--brand-accent-on-primary,#c9c9c9)]", editing && "w-full", padding)}>{inside}</div>
      ) : (
        <div className={cn("message-cut max-w-full bg-accent p-px", editing && "w-full")}>
          <div className={cn("message-cut bg-(--cc-raised)", padding)}>{inside}</div>
        </div>
      )}
      {m.edited && !editing && <p className={cn("m-0 text-ink-muted", size.name)}>Edited</p>}
      {m.mine && !editing && m.secondsLeft > 0 && (
        <FirstMinute message={m} pageAt={pageAt} tone={tone} onEdit={() => { setEditing(true); }} onUnsend={() => changes.unsend(m.id)} />
      )}
    </article>
  );
}

/** Edit and Unsend, for the minute Postgres allows. It counts from the server's own number, never the phone's clock. */
function FirstMinute({ message, pageAt, tone, onEdit, onUnsend }: { message: Message; pageAt: number; tone: Tone; onEdit: () => void; onUnsend: () => Promise<string | null> }) {
  const [now, setNow] = useState(pageAt);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const left = secondsLeftAt(message, pageAt, Math.max(now, pageAt));
  const over = left === 0;
  useEffect(() => {
    if (over) return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1_000);
    return () => {
      window.clearInterval(timer);
    };
  }, [over]);
  if (over && error === null) return null;
  return (
    <div className={cn("flex flex-wrap items-center justify-end gap-1", SIZES[tone].link)}>
      {!over && (
        <>
          {message.body !== null && (
            <TapButton className={QUIET_LINK} disabled={busy} onClick={onEdit}>
              Edit
            </TapButton>
          )}
          <TapButton
            className={QUIET_LINK}
            disabled={busy}
            onClick={() => {
              setBusy(true);
              setError(null);
              void onUnsend().then((refusal) => {
                setBusy(false);
                setError(refusal);
              });
            }}
          >
            Unsend
          </TapButton>
          <span className="tabular font-hud text-ink-muted">{leftLabel(left)}</span>
        </>
      )}
      {error !== null && (
        <p role="alert" className="m-0 w-full text-right text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

function EditBox({ message, tone, onSave, onClose }: { message: Message; tone: Tone; onSave: (body: string) => Promise<string | null>; onClose: () => void }) {
  const [text, setText] = useState(message.body ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    if (text.trim() === "" && message.files.length === 0) {
      setError("Write something, or unsend it instead.");
      return;
    }
    if (charCount(text.trim()) > MESSAGE_MAX) {
      setError("A message can be up to 4,000 characters.");
      return;
    }
    setSaving(true);
    setError(null);
    const refusal = await onSave(text);
    setSaving(false);
    if (refusal === null) onClose();
    else setError(refusal);
  };
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <textarea
        aria-label="Edit your message"
        value={text}
        readOnly={saving}
        autoFocus
        rows={2}
        onChange={(event) => { setText(event.target.value); }}
        className={cn("field-sizing-content max-h-60 w-full resize-none border border-accent bg-transparent px-3 py-2 text-inherit", SIZES[tone].box)}
      />
      {error !== null && <p role="alert" className="m-0 text-[15px] font-semibold">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={saving} className="min-h-12 flex-1 border border-accent bg-accent px-4 text-base font-semibold text-accent-ink in-data-[theme=daylight]:text-brand disabled:opacity-50">
          {saving ? "Saving…" : "Save"}
        </button>
        <TapButton className="min-h-12 border border-accent px-4 text-base font-medium" disabled={saving} onClick={onClose}>
          Cancel
        </TapButton>
      </div>
    </form>
  );
}

function Files({ message }: { message: Message }) {
  const photos = message.files.filter((f) => f.mime !== "application/pdf");
  const pdfs = message.files.filter((f) => f.mime === "application/pdf");
  const who = message.mine ? "you" : message.author;
  return (
    <>
      {photos.length > 0 && (
        <ul className={cn("m-0 grid list-none gap-1.5 p-0", photos.length === 1 ? "w-60 grid-cols-1" : "w-[270px] grid-cols-2", "max-w-full")}>
          {photos.map((f, i) => (
            <li key={f.id}>
              <Photo file={f} alt={photos.length === 1 ? `Photo from ${who}` : `Photo ${String(i + 1)} of ${String(photos.length)} from ${who}`} />
            </li>
          ))}
        </ul>
      )}
      {pdfs.map((f) => (
        <a key={f.id} href={fileUrl(f.id)} target="_blank" rel="noreferrer" className="flex min-h-13 items-center gap-3 border border-line-strong px-3 py-1.5 text-inherit no-underline in-data-[theme=daylight]:border-accent">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round" aria-hidden="true" className="size-6.5 shrink-0 text-accent">
            <path d="M6 3h8l4.5 4.5V21H6zM14 3v4.5h4.5M9 12h6.5M9 15.5h6.5" />
          </svg>
          <span className="flex min-w-0 flex-col leading-[1.3]">
            <span className="text-[15px] font-semibold [overflow-wrap:anywhere]">{f.name}</span>
            {f.bytes !== null && <span className="text-[13px] opacity-75">{sizeLabel(f.bytes)}</span>}
          </span>
        </a>
      ))}
    </>
  );
}

/** The small copy in the message, in a box of its own size so nothing moves when it arrives; a tap opens the large one. */
function Photo({ file, alt }: { file: MessageFile; alt: string }) {
  return (
    <a href={fileUrl(file.large ?? file.id)} target="_blank" rel="noreferrer" className="block">
      <img src={fileUrl(file.small ?? file.id)} alt={alt} className="block aspect-[4/3] w-full bg-black/20 object-cover" />
    </a>
  );
}
