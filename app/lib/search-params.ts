import { z } from "zod";

const uuid = z.uuid();
const signInMethod = z.enum(["password", "link"]);
const brandSlot = z.enum(["logo", "logo_dark", "icon", "sign_in_image"]);

/** The homeowner portal's `?job=`: a job id, or null for anything else. */
export function jobParam(url: URL): string | null {
  const parsed = uuid.safeParse(url.searchParams.get("job"));
  return parsed.success ? parsed.data : null;
}

/** The sign-in page's `?method=`: the password form only when asked for exactly; the email link otherwise. */
export function signInMethodParam(url: URL): "password" | "link" {
  const parsed = signInMethod.safeParse(url.searchParams.get("method"));
  return parsed.success ? parsed.data : "link";
}

/** The brand art upload's `?slot=` (used before the body is read); the logo when missing or unknown. */
export function brandSlotParam(url: URL): z.infer<typeof brandSlot> {
  const parsed = brandSlot.safeParse(url.searchParams.get("slot"));
  return parsed.success ? parsed.data : "logo";
}
