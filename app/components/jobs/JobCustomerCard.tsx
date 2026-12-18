import { useEffect, useId, useState } from "react";
import { Form } from "react-router";
import { Panel } from "~/components/command/Panel";
import { Button } from "~/components/ui/button";
import { CustomerFields } from "~/components/jobs/CustomerFields";
import type { JobCustomer } from "~/lib/jobs.server";
import { formatPhone } from "~/lib/leads";

/**
 * The job panel's Customer card (locked mockup NewJob, spec 2026-12-17 §5): who the job is for, with Send invite while
 * their portal invite is held. A job made by hand before customers were required gets Add customer; one made by
 * hand can change its customer until the homeowner joins (set_job_customer decides).
 */
export function JobCustomerCard({
  customer,
  heldInviteEmail,
  canChange,
  saved,
  message,
  busy,
}: {
  customer: JobCustomer | null;
  heldInviteEmail: string | null;
  canChange: boolean;
  /** The last customer save succeeded: the form closes. */
  saved: boolean;
  message: React.ReactNode;
  busy: boolean;
}) {
  const headingId = useId();
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (saved) setEditing(false);
  }, [saved]);

  return (
    <Panel
      title="Customer"
      headingId={headingId}
      aside={heldInviteEmail !== null && <span className="hud border border-line-strong px-1.5 py-px text-[10px] text-accent">Invite held</span>}
    >
      {editing ? (
        <Form method="post" preventScrollReset className="flex flex-col gap-3">
          <input type="hidden" name="intent" value="set-customer" />
          <CustomerFields idPrefix="job-customer" showInvite={false} />
          {message}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save customer"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setEditing(false);
              }}
            >
              Cancel
            </Button>
          </div>
        </Form>
      ) : customer === null ? (
        <div className="flex flex-col gap-3">
          <p className="m-0 text-[15px] text-ink-muted">No customer on this job yet. Add one so the homeowner can sign in.</p>
          {message}
          <Button
            type="button"
            onClick={() => {
              setEditing(true);
            }}
          >
            Add customer
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <span className="text-[16px] font-semibold">{customer.name}</span>
          {customer.phone !== null && (
            <a href={`tel:${customer.phone}`} className="tabular min-h-7 text-[15px] text-accent">
              {formatPhone(customer.phone)}
            </a>
          )}
          {customer.email !== null && <span className="text-[15px]">{customer.email}</span>}
          {message}
          <div className="flex flex-wrap gap-2">
            {heldInviteEmail !== null && (
              <Form method="post" preventScrollReset>
                <input type="hidden" name="intent" value="send-invite" />
                <Button type="submit" variant="secondary" disabled={busy}>
                  Send invite
                </Button>
              </Form>
            )}
            {canChange && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setEditing(true);
                }}
              >
                Change
              </Button>
            )}
          </div>
        </div>
      )}
    </Panel>
  );
}
