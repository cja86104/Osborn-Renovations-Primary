import type { ReactNode } from "react";
import { Form } from "react-router";

type SignOutButtonProps = { className?: string; children?: ReactNode };

/** Posts to the sign-out route (sign-out is POST-only). The accessible name is always "Sign out". */
export function SignOutButton({ className, children }: SignOutButtonProps) {
  return (
    <Form method="post" action="/auth/sign-out">
      <button type="submit" className={className} aria-label={children === undefined ? undefined : "Sign out"}>
        {children ?? "Sign out"}
      </button>
    </Form>
  );
}

/** A door-and-arrow sign-out icon for title bars. */
export function SignOutIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <path d="M14 4H6v16h8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M11 12h9M17 8.5l3.5 3.5-3.5 3.5" fill="none" stroke="var(--color-accent)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
