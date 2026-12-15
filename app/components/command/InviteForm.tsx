import { useState } from "react";
import { Form } from "react-router";
import { PayBox } from "~/components/command/PayFields";
import { SettingField } from "~/components/settings/SettingsParts";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { fieldClass, Input } from "~/components/ui/input";
import { APP_ROLES, type AppRole, canInvite, roleLabel, STAFF_ROLES } from "~/lib/auth/roles";
import { payHint } from "~/lib/staff-pay";
import { cn } from "~/lib/utils";

type Choice = { id: string; name: string };
export type InviteValues = {
  email: string;
  displayName: string;
  role: string;
  jobId: string;
  subCompanyId: string;
  payType: string;
  payAmount: string;
};
type Field = keyof InviteValues;

type InviteFormProps = {
  /** Invite someone (an email goes out) or Add staff (owner only, 0037: no email, staff roles only). */
  mode: "invite" | "add";
  inviterRole: AppRole;
  /** Each staff role's labor rate today (owners only), named in the Pay box's hint. */
  roleRates: readonly { role: AppRole; cents: number | null }[];
  jobs: Choice[];
  companies: Choice[];
  /** Values to start with: a preset from the job panel or a company card, or what was typed before an error. */
  values: Partial<InviteValues>;
  fieldErrors?: Partial<Record<Field, string>>;
  error?: string;
  busy: boolean;
  onCancel: () => void;
};

/**
 * Invite someone (spec 2026-12-09 §5.4): email, name, role (only the roles the signed-in person may invite, the same
 * rule create_invitation enforces), the job for homeowners and trade partners (optional for crew), and the company
 * for trade partners. Posts to the People screen. An owner choosing a staff role also gets the Pay box (0037). Add staff
 * (mode "add") is the same form for staff roles only, with no company field and no email sent.
 */
export function InviteForm({ mode, inviterRole, roleRates, jobs, companies, values, fieldErrors = {}, error, busy, onCancel }: InviteFormProps) {
  const roles = APP_ROLES.filter((r) => canInvite(inviterRole, r) && (mode === "invite" || (STAFF_ROLES as readonly AppRole[]).includes(r)));
  const [role, setRole] = useState(values.role !== undefined && values.role !== "" ? values.role : "crew");
  const needsJob = role === "homeowner" || role === "sub";
  const takesJob = needsJob || role === "crew_lead" || role === "crew";
  const staffRole = STAFF_ROLES.find((r) => r === role);
  const prefix = mode === "invite" ? "invite" : "add";
  const describe = (field: Field) => (fieldErrors[field] !== undefined ? `${prefix}-${field}-error` : undefined);
  const fieldError = (field: Field) =>
    fieldErrors[field] === undefined ? null : (
      <p id={`${prefix}-${field}-error`} role="alert" className="m-0 text-sm text-danger">
        {fieldErrors[field]}
      </p>
    );

  return (
    <Form method="post" action="/office/people" className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="intent" value={mode === "invite" ? "invite" : "add-staff"} />
      <SettingField id={`${prefix}-email`} label="Email" htmlFor={`${prefix}-email-input`} isSet>
        <Input
          id={`${prefix}-email-input`}
          name="email"
          type="email"
          required
          defaultValue={values.email ?? ""}
          autoComplete="off"
          aria-invalid={fieldErrors.email !== undefined}
          aria-describedby={describe("email")}
        />
        {fieldError("email")}
      </SettingField>
      <SettingField id={`${prefix}-name`} label="Name" htmlFor={`${prefix}-name-input`} isSet>
        <Input
          id={`${prefix}-name-input`}
          name="displayName"
          required
          maxLength={120}
          defaultValue={values.displayName ?? ""}
          aria-invalid={fieldErrors.displayName !== undefined}
          aria-describedby={describe("displayName")}
        />
        {fieldError("displayName")}
      </SettingField>
      <SettingField id={`${prefix}-role`} label="Role" htmlFor={`${prefix}-role-input`} isSet>
        <select
          id={`${prefix}-role-input`}
          name="role"
          value={role}
          onChange={(event) => {
            setRole(event.target.value);
          }}
          className={cn(fieldClass, "h-11 max-w-72")}
          aria-invalid={fieldErrors.role !== undefined}
          aria-describedby={describe("role")}
        >
          {roles.map((r) => (
            <option key={r} value={r}>
              {roleLabel(r)}
            </option>
          ))}
        </select>
        {fieldError("role")}
      </SettingField>
      {takesJob && (
        <SettingField id={`${prefix}-job`} label={needsJob ? "Job" : "Job (optional)"} htmlFor={`${prefix}-job-input`} isSet>
          <select
            id={`${prefix}-job-input`}
            name="jobId"
            defaultValue={values.jobId ?? ""}
            className={cn(fieldClass, "h-11")}
            aria-invalid={fieldErrors.jobId !== undefined}
            aria-describedby={describe("jobId")}
          >
            <option value="">{needsJob ? "Choose a job" : "No job yet"}</option>
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.name}
              </option>
            ))}
          </select>
          {fieldError("jobId")}
        </SettingField>
      )}
      {mode === "invite" && role === "sub" && (
        <SettingField id={`${prefix}-company`} label="Trade partner company" htmlFor={`${prefix}-company-input`} isSet>
          <select
            id={`${prefix}-company-input`}
            name="subCompanyId"
            defaultValue={values.subCompanyId ?? ""}
            className={cn(fieldClass, "h-11")}
            aria-invalid={fieldErrors.subCompanyId !== undefined}
            aria-describedby={describe("subCompanyId")}
          >
            <option value="">Choose a company</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {fieldError("subCompanyId")}
        </SettingField>
      )}
      {inviterRole === "owner" && staffRole !== undefined && (
        <PayBox
          idPrefix={prefix}
          payType={values.payType ?? ""}
          payAmount={values.payAmount ?? ""}
          errors={{ payType: fieldErrors.payType, payAmount: fieldErrors.payAmount }}
          hint={payHint(roleLabel(staffRole), roleRates.find((r) => r.role === staffRole)?.cents ?? null)}
        />
      )}
      {error !== undefined && <FormMessage tone="error">{error}</FormMessage>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          {mode === "invite" ? (busy ? "Sending…" : "Send invitation") : busy ? "Adding…" : "Add staff"}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </Form>
  );
}
