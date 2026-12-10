import { useState } from "react";
import { Form } from "react-router";
import { SettingField } from "~/components/settings/SettingsParts";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { fieldClass, Input } from "~/components/ui/input";
import { APP_ROLES, type AppRole, canInvite, roleLabel } from "~/lib/auth/roles";
import { cn } from "~/lib/utils";

type Choice = { id: string; name: string };
export type InviteValues = { email: string; displayName: string; role: string; jobId: string; subCompanyId: string };
type Field = keyof InviteValues;

type InviteFormProps = {
  inviterRole: AppRole;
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
 * for trade partners. Posts to the People screen.
 */
export function InviteForm({ inviterRole, jobs, companies, values, fieldErrors = {}, error, busy, onCancel }: InviteFormProps) {
  const roles = APP_ROLES.filter((r) => canInvite(inviterRole, r));
  const [role, setRole] = useState(values.role !== undefined && values.role !== "" ? values.role : "crew");
  const needsJob = role === "homeowner" || role === "sub";
  const takesJob = needsJob || role === "crew_lead" || role === "crew";
  const describe = (field: Field) => (fieldErrors[field] !== undefined ? `invite-${field}-error` : undefined);
  const fieldError = (field: Field) =>
    fieldErrors[field] === undefined ? null : (
      <p id={`invite-${field}-error`} className="m-0 text-sm text-danger">
        {fieldErrors[field]}
      </p>
    );

  return (
    <Form method="post" action="/office/people" className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="intent" value="invite" />
      <SettingField id="invite-email" label="Email" htmlFor="invite-email-input" isSet>
        <Input
          id="invite-email-input"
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
      <SettingField id="invite-name" label="Name" htmlFor="invite-name-input" isSet>
        <Input
          id="invite-name-input"
          name="displayName"
          required
          maxLength={120}
          defaultValue={values.displayName ?? ""}
          aria-invalid={fieldErrors.displayName !== undefined}
          aria-describedby={describe("displayName")}
        />
        {fieldError("displayName")}
      </SettingField>
      <SettingField id="invite-role" label="Role" htmlFor="invite-role-input" isSet>
        <select
          id="invite-role-input"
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
        <SettingField id="invite-job" label={needsJob ? "Job" : "Job (optional)"} htmlFor="invite-job-input" isSet>
          <select
            id="invite-job-input"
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
      {role === "sub" && (
        <SettingField id="invite-company" label="Trade partner company" htmlFor="invite-company-input" isSet>
          <select
            id="invite-company-input"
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
      {error !== undefined && <FormMessage tone="error">{error}</FormMessage>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? "Sending…" : "Send invitation"}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </Form>
  );
}
