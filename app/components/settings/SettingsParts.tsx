import type { ReactNode } from "react";
import { Label } from "~/components/ui/label";

const NOT_SET = "Not set yet";

/** A read-only setting: label and value, or "Not set yet". */
export function SettingValue({ id, label, value }: { id: string; label: string; value: string | null }) {
  return (
    <div data-testid={`field-${id}`} className="flex flex-col gap-0.5">
      <dt className="text-sm text-ink-muted">{label}</dt>
      <dd className="m-0 text-[15px] whitespace-pre-line text-ink">{value ?? NOT_SET}</dd>
    </div>
  );
}

/** An editable setting: label, a "Not set yet" note while it has no saved value, then the control. */
export function SettingField({
  id,
  label,
  htmlFor,
  isSet,
  hint,
  children,
}: {
  id: string;
  label: string;
  htmlFor: string;
  isSet: boolean;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div data-testid={`field-${id}`} className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <Label htmlFor={htmlFor}>{label}</Label>
        {!isSet && <span className="hud text-[11px] text-ink-muted">{NOT_SET}</span>}
      </div>
      {children}
      {hint !== undefined && <p className="m-0 text-sm text-ink-muted">{hint}</p>}
    </div>
  );
}
