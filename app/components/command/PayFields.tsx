import { useState } from "react";
import { fieldClass, Input } from "~/components/ui/input";
import { isPayType, PAY_PER, PAY_TYPE_LABELS, PAY_TYPES } from "~/lib/staff-pay";
import { cn } from "~/lib/utils";

type PayFieldsProps = {
  /** Prefix for the field ids, unique on the page (`invite`, `add`, `pay-<userId>`). */
  idPrefix: string;
  payType: string;
  payAmount: string;
  errors?: { payType?: string; payAmount?: string };
  /** The hint under the fields; the Pay box's own when omitted. */
  hint?: string;
};

/**
 * Pay type and Amount (0037; locked mockups docs/design/2026-12-15-staff-pay-mockups/). Shown to owners only. The
 * Amount has no maxLength: the server reads it and says what is wrong.
 */
export function PayInputs({ idPrefix, payType, payAmount, errors = {}, hint }: PayFieldsProps) {
  const [type, setType] = useState(payType);
  const describe = (field: "payType" | "payAmount") => (errors[field] !== undefined ? `${idPrefix}-${field}-error` : undefined);
  const error = (field: "payType" | "payAmount") =>
    errors[field] === undefined ? null : (
      <p id={`${idPrefix}-${field}-error`} role="alert" className="m-0 text-sm text-danger">
        {errors[field]}
      </p>
    );
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${idPrefix}-pay-type`} className="text-sm font-semibold">
            Pay type
          </label>
          <select
            id={`${idPrefix}-pay-type`}
            name="payType"
            value={type}
            onChange={(event) => {
              setType(event.target.value);
            }}
            className={cn(fieldClass, "h-11")}
            aria-invalid={errors.payType !== undefined}
            aria-describedby={describe("payType")}
          >
            <option value="">Choose</option>
            {PAY_TYPES.map((t) => (
              <option key={t} value={t}>
                {PAY_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
          {error("payType")}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${idPrefix}-pay-amount`} className="text-sm font-semibold">
            Amount
          </label>
          <div className="flex items-center gap-2">
            <Input
              id={`${idPrefix}-pay-amount`}
              name="payAmount"
              inputMode="decimal"
              autoComplete="off"
              defaultValue={payAmount}
              className="tabular min-w-0 flex-1"
              aria-invalid={errors.payAmount !== undefined}
              aria-describedby={describe("payAmount")}
            />
            {isPayType(type) && <span className="text-sm whitespace-nowrap text-ink-muted">{PAY_PER[type]}</span>}
          </div>
          {error("payAmount")}
        </div>
      </div>
      <p className="m-0 text-sm text-ink-muted">{hint ?? "Leave empty to use the company rate for the role. You can change it later in People · Staff."}</p>
    </div>
  );
}

/** The gold-framed Pay box on the Invite and Add staff forms. */
export function PayBox(props: PayFieldsProps) {
  return (
    <fieldset className="m-0 flex flex-col gap-3 border border-accent px-4 pt-2 pb-4">
      <legend className="hud px-2 text-[11px] font-bold tracking-[0.16em] text-accent uppercase">Pay · only owners see this</legend>
      <PayInputs {...props} />
    </fieldset>
  );
}
