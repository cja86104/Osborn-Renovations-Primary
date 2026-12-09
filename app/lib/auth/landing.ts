import { homePathFor } from "./areas";
import type { AppRole } from "./roles";

/**
 * Where the bare "/" address sends someone: their own area's home when signed in, sign-in otherwise. Every
 * "go home" default (sign-in, email links, invitations, notification emails) points at "/" so nobody is sent
 * to /office unless they belong there.
 */
export function homeOrSignIn(role: AppRole | null): string {
  return role === null ? "/auth/sign-in" : homePathFor(role);
}

/** The sign-in address for someone who opened `pathname` + `search`; the home address adds no `next`. */
export function signInPathFor(pathname: string, search: string, reason?: "inactive" | "email-link"): string {
  const params = new URLSearchParams();
  const page = `${pathname}${search}`;
  if (page !== "/") params.set("next", page);
  if (reason !== undefined) params.set("reason", reason);
  const query = params.toString();
  return query === "" ? "/auth/sign-in" : `/auth/sign-in?${query}`;
}
