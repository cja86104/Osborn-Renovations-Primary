import { useState } from "react";
import { SettingField } from "~/components/settings/SettingsParts";
import { Textarea } from "~/components/ui/textarea";
import { charCount, CREW_NOTES_MAX, WORK_DETAILS_MAX } from "~/lib/jobs";

const WORK_DETAILS_HINT = "What the homeowner wants done. No prices: crew, trade partners and the homeowner can read this.";
const CREW_NOTES_HINT = "Lockbox, pets, access, anything the crew should know. Crew and trade partners can read this; the homeowner can't.";

/** One text box with its count once it passes 90% of the limit (counted as Postgres counts, 0033). */
function JobTextBox({
  id,
  name,
  label,
  hint,
  max,
  rows,
  initial,
  creating,
}: {
  id: string;
  name: string;
  label: string;
  hint: string;
  max: number;
  rows: number;
  initial: string | null;
  creating: boolean;
}) {
  const [count, setCount] = useState(charCount((initial ?? "").trim()));
  return (
    <SettingField id={id} label={label} htmlFor={name} isSet={creating || initial !== null} hint={hint}>
      <Textarea
        id={name}
        name={name}
        rows={rows}
        defaultValue={initial ?? ""}
        onChange={(event) => {
          // Counted as the server counts it: trimmed, in characters.
          setCount(charCount(event.currentTarget.value.trim()));
        }}
      />
      <p aria-live="polite" className={count > max ? "m-0 text-sm text-danger" : "m-0 text-sm text-ink-muted"}>
        {count > max * 0.9 ? `${count.toLocaleString("en-US")} of ${max.toLocaleString("en-US")}` : ""}
      </p>
    </SettingField>
  );
}

/**
 * Work details and crew notes on New job and the job panel (spec 2026-12-13). No maxLength on the boxes: the
 * browser counts UTF-16 units, so an emoji would count twice; the count and the server enforce the limit.
 */
export function JobTextFields({
  workDetails,
  crewNotes,
  creating = false,
}: {
  workDetails: string | null;
  crewNotes: string | null;
  /** New job: no "Not set yet" notes on a form that hasn't saved anything. */
  creating?: boolean;
}) {
  return (
    <>
      <JobTextBox
        id="job-work-details-input"
        name="workDetails"
        label="Work details"
        hint={WORK_DETAILS_HINT}
        max={WORK_DETAILS_MAX}
        rows={5}
        initial={workDetails}
        creating={creating}
      />
      <JobTextBox
        id="job-crew-notes-input"
        name="crewNotes"
        label="Crew notes"
        hint={CREW_NOTES_HINT}
        max={CREW_NOTES_MAX}
        rows={3}
        initial={crewNotes}
        creating={creating}
      />
    </>
  );
}

/** The saved values for the job panel's read-only view: line breaks kept, long words wrapped, "Not set yet" when empty. */
export function JobTextValues({ workDetails, crewNotes }: { workDetails: string | null; crewNotes: string | null }) {
  return (
    <>
      {[
        { id: "job-work-details", label: "Work details", value: workDetails },
        { id: "job-crew-notes", label: "Crew notes", value: crewNotes },
      ].map((field) => (
        <div key={field.id} data-testid={`field-${field.id}`} className="flex flex-col gap-0.5">
          <dt className="text-sm text-ink-muted">{field.label}</dt>
          <dd className="m-0 text-[15px] whitespace-pre-line text-ink [overflow-wrap:anywhere]">{field.value ?? "Not set yet"}</dd>
        </div>
      ))}
    </>
  );
}
