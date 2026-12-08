import { redirect } from "react-router";

/**
 * The bare "/" address has no page until the public website (Phase 2B). Forward to the office, whose
 * loader sends signed-out visitors to sign-in and back again afterwards.
 */
export function loader() {
  return redirect("/office");
}
