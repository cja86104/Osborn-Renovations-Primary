import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../../app/lib/database.types.ts";
import type { BootstrapInput } from "./bootstrap-args.ts";

type Admin = SupabaseClient<Database>;

export class BootstrapError extends Error {
  /** The auth user that was created and then deleted again, when a later step failed. */
  readonly rolledBackUserId: string | null;
  constructor(message: string, rolledBackUserId: string | null, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "BootstrapError";
    this.rolledBackUserId = rolledBackUserId;
  }
}

/** Throws when the installation already has an owner: bootstrap is a one-time step. */
export async function assertNoOwner(admin: Admin): Promise<void> {
  const { count, error } = await admin.from("profiles").select("id", { count: "exact", head: true }).eq("role", "owner");
  if (error !== null) throw new BootstrapError(`Could not check for an existing owner: ${error.message}`, null, error);
  if ((count ?? 0) > 0) {
    throw new BootstrapError("An owner already exists. Bootstrap only sets up a brand-new installation.", null);
  }
}

/**
 * Creates the owner's login (no password: they sign in by email link and set one in their account),
 * their profile and contact, the single company settings row and the financial settings row.
 * If any step after the login fails, the login is deleted again.
 */
export async function createOwnerAndCompany(
  admin: Admin,
  input: Omit<BootstrapInput, "target">,
): Promise<{ userId: string }> {
  const created = await admin.auth.admin.createUser({ email: input.email, email_confirm: true });
  if (created.error !== null) throw new BootstrapError(`Could not create the owner login: ${created.error.message}`, null, created.error);
  const userId = created.data.user.id;

  try {
    const profile = await admin.from("profiles").insert({ id: userId, role: "owner", display_name: input.displayName });
    if (profile.error !== null) throw profile.error;
    const contact = await admin.from("profile_contacts").insert({ profile_id: userId, email: input.email });
    if (contact.error !== null) throw contact.error;
    const settings = await admin.from("company_settings").upsert(
      {
        id: true,
        legal_name: input.legalName,
        timezone: input.timezone,
        brand_primary: input.brandPrimary,
        brand_secondary: input.brandSecondary,
        updated_by: userId,
      },
      { onConflict: "id" },
    );
    if (settings.error !== null) throw settings.error;
    const financial = await admin.from("company_financial_settings").upsert({ id: true }, { onConflict: "id", ignoreDuplicates: true });
    if (financial.error !== null) throw financial.error;
  } catch (err) {
    const message = err instanceof Error ? err.message : typeof err === "object" && err !== null && "message" in err ? String(err.message) : String(err);
    const removed = await admin.auth.admin.deleteUser(userId);
    if (removed.error !== null) {
      throw new BootstrapError(`Bootstrap failed (${message}) and the login ${userId} could not be removed; delete it in the dashboard.`, null, err);
    }
    throw new BootstrapError(`Bootstrap failed and was rolled back: ${message}`, userId, err);
  }
  return { userId };
}

export async function bootstrapOwner(admin: Admin, input: Omit<BootstrapInput, "target">): Promise<{ userId: string }> {
  await assertNoOwner(admin);
  return createOwnerAndCompany(admin, input);
}
