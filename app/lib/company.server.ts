import type { Database } from "~/lib/database.types";
import { type MapView, parseMapView } from "~/lib/map/map-view";
import { NOTIFICATION_KINDS } from "~/lib/notification-kinds";
import { parseHexColor } from "~/lib/theme/brand";
import { z } from "zod";
import type { ServerCtx } from "~/lib/auth/session.server";
import { detectAllowedType } from "~/lib/files/file-type.server";
import { LOGO_MAX_BYTES, LOGO_MAX_LABEL } from "~/lib/files/limits";
import { discardAfterFailure, UploadError, uploadFile } from "~/lib/files/upload.server";
import type { AppSupabaseClient } from "~/lib/supabase/server.server";

export type CompanyPublic = Database["public"]["Views"]["company_public"]["Row"];

/** The company's public projection, or null before the first owner has set the company up. */
export async function getCompanyPublic(supabase: AppSupabaseClient): Promise<CompanyPublic | null> {
  const { data, error } = await supabase.from("company_public").select("*").maybeSingle();
  if (error !== null) throw error;
  return data;
}

/** DBA when set, otherwise the legal name. */
export function companyDisplayName(company: Pick<CompanyPublic, "legal_name" | "dba">): string {
  const dba = company.dba?.trim() ?? "";
  return dba !== "" ? dba : company.legal_name;
}

/** The company's display name from the public projection, or null before setup. */
export async function getCompanyDisplayName(supabase: AppSupabaseClient): Promise<string | null> {
  const company = await getCompanyPublic(supabase);
  return company === null ? null : companyDisplayName(company);
}

/** The owner-set office map view, or null when unset or when the signed-in user is not org staff (RLS hides the row). */
export async function getMapView(supabase: AppSupabaseClient): Promise<MapView | null> {
  const { data, error } = await supabase
    .from("company_settings")
    .select("map_center_lat, map_center_lng, map_zoom")
    .maybeSingle();
  if (error !== null) throw error;
  return data === null ? null : parseMapView(data);
}

// ───────────────────────── Settings form schemas (Phase 1 Task 10) ─────────────────────────

/** Optional text: trimmed, and empty becomes null (shown as "Not set yet"). */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v));

/** An HTML checkbox: "on" when ticked, absent (null) or empty otherwise. */
const checkbox = z
  .union([z.literal("on"), z.literal(""), z.null()])
  .transform((v) => v === "on");

function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const hexColor = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const parsed = parseHexColor(v);
    if (parsed === null) {
      ctx.addIssue({ code: "custom", message: "Use a color like #0F2340." });
      return z.NEVER;
    }
    return parsed;
  });

export const companyProfileSchema = z.object({
  legalName: z.string().trim().min(1, "Enter the company's legal name.").max(200),
  dba: optionalText(200),
  phone: optionalText(40),
  email: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .pipe(z.email("Enter a valid email address.").nullable()),
  addressLine1: optionalText(200),
  addressLine2: optionalText(200),
  city: optionalText(120),
  region: optionalText(120),
  postalCode: optionalText(20),
  timezone: z.string().trim().refine(isTimeZone, "Choose a valid time zone, like America/New_York."),
  brandPrimary: hexColor,
  brandSecondary: hexColor,
  trades: z
    .string()
    .max(1000)
    .transform((v) =>
      v
        .split(",")
        .map((t) => t.trim())
        .filter((t) => t !== ""),
    ),
  insurerName: optionalText(200),
  insurerPolicyNumber: optionalText(80),
});

/** Percent text with up to two decimals, 0–100, as integer basis points; empty stays unset. */
const percentBps = z
  .string()
  .trim()
  .transform((v, ctx) => {
    if (v === "") return null;
    const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(v);
    if (match === null) {
      ctx.addIssue({ code: "custom", message: "Use a percent between 0 and 100, with up to two decimals." });
      return z.NEVER;
    }
    const bps = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
    if (bps > 10000) {
      ctx.addIssue({ code: "custom", message: "Use a percent between 0 and 100." });
      return z.NEVER;
    }
    return bps;
  });

export const financialSchema = z
  .object({ markup: percentBps, overhead: percentBps, salesTax: percentBps })
  .transform((v) => ({ markupBps: v.markup, overheadBps: v.overhead, salesTaxBps: v.salesTax }));

/** Dollars text with up to two decimals as integer cents. */
const dollarsToCents = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const match = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(v);
    if (match === null) {
      ctx.addIssue({ code: "custom", message: "Enter dollars and cents, like 42.50." });
      return z.NEVER;
    }
    return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  });

/** A labor rate; `today` is the company's date (YYYY-MM-DD) for the backdating rule. */
export const laborRateSchema = (today: string) =>
  z
    .object({
      role: z.enum(["owner", "office", "crew_lead", "crew"], { error: "Choose a staff role." }),
      rate: dollarsToCents,
      effectiveFrom: z.iso.date("Choose the date the rate starts."),
      confirmBackdate: checkbox,
    })
    .refine((v) => v.effectiveFrom >= today || v.confirmBackdate, {
      error: "That date is in the past. Tick the box to confirm backdating this rate.",
      path: ["effectiveFrom"],
    })
    .transform((v) => ({ role: v.role, rateCents: v.rate, effectiveFrom: v.effectiveFrom }));

export const identifierSchema = z.object({
  label: z.string().trim().min(1, "Enter a label, like PA HIC number.").max(80),
  value: z.string().trim().min(1, "Enter the number or value.").max(120),
  showOnDocuments: checkbox,
  showOnWebsite: checkbox,
});

/** Settings · Terms' warranty, payment and deposit text. The contract wording is the contract template (0042). */
export const termsSchema = z.object({
  warrantyTerms: optionalText(20000),
  paymentTerms: optionalText(20000),
  depositRules: optionalText(20000),
});

/** A required number from a form field: a missing or blank field is an error, never 0. */
const requiredNumber = (min: number, max: number) =>
  z.string().trim().min(1).transform(Number).pipe(z.number().min(min).max(max));

/** The office map view chosen in the picker. A literal "0" is a real coordinate and is kept. */
export const mapLocationSchema = z.object({
  lat: requiredNumber(-90, 90),
  lng: requiredNumber(-180, 180),
  zoom: requiredNumber(3, 18),
});

/** Company-wide notification defaults, one in-app/email pair per notification kind. */
export const notificationDefaultsSchema = z
  .record(z.string(), z.union([z.literal("on"), z.literal(""), z.null()]))
  .transform((form) =>
    Object.fromEntries(
      NOTIFICATION_KINDS.map((k) => [
        k.kind,
        { inApp: form[`${k.kind}.inApp`] === "on", email: form[`${k.kind}.email`] === "on" },
      ]),
    ),
  );

export type CompanySettings = Database["public"]["Tables"]["company_settings"]["Row"];

/** The full company settings row (owner and office; RLS returns nothing for other roles). */
export async function getCompanySettings(ctx: Pick<ServerCtx, "supabase">): Promise<CompanySettings> {
  const { data, error } = await ctx.supabase.from("company_settings").select("*").single();
  if (error !== null) throw error;
  return data;
}

/** The pieces of brand art company settings hold (0016), and the column each one lives in. */
export type BrandSlot = "logo" | "logo_dark" | "icon" | "sign_in_image";

const BRAND_SLOTS = {
  logo: { label: "logo", labelPlural: "Logos" },
  logo_dark: { label: "logo for dark backgrounds", labelPlural: "Logos" },
  icon: { label: "app icon", labelPlural: "Icons" },
  sign_in_image: { label: "sign-in picture", labelPlural: "Pictures" },
} as const satisfies Record<BrandSlot, { label: string; labelPlural: string }>;

type CompanySettingsUpdate = Database["public"]["Tables"]["company_settings"]["Update"];

/** The company settings change that puts `fileId` in a brand slot. */
function brandSlotUpdate(slot: BrandSlot, fileId: string): CompanySettingsUpdate {
  switch (slot) {
    case "logo":
      return { logo_file_id: fileId };
    case "logo_dark":
      return { logo_dark_file_id: fileId };
    case "icon":
      return { icon_file_id: fileId };
    case "sign_in_image":
      return { sign_in_image_file_id: fileId };
  }
}

/**
 * Stores a new piece of company brand art: the original stays a private staff file and only its EXIF-free
 * derivatives are published in the public-site bucket. The slot's column points at the published 1600 px copy
 * that the website, documents, app icons and screens use. If the company row can't take it, the upload is
 * removed again.
 */
export async function saveBrandAsset(ctx: ServerCtx, slot: BrandSlot, bytes: Buffer, originalName: string | null): Promise<string> {
  const { label, labelPlural } = BRAND_SLOTS[slot];
  if (bytes.length === 0) throw new UploadError("empty", `Choose a ${label} file first.`);
  if (bytes.length > LOGO_MAX_BYTES) throw new UploadError("too_large", `${labelPlural} can be up to ${LOGO_MAX_LABEL}.`);
  const type = await detectAllowedType(bytes);
  if (type === null || type === "application/pdf") {
    throw new UploadError("unsupported_type", `Upload the ${label} as a JPEG, PNG or WebP image.`);
  }
  const uploaded = await uploadFile(ctx, { bytes, originalName, jobId: null, audience: "staff", publishToSite: true });
  const published = uploaded.derivatives.find((d) => d.variant === "w1600");
  if (published === undefined) {
    const failure = new UploadError("storage_failed", `The ${label} couldn't be prepared. Please try again.`);
    await discardAfterFailure(ctx, uploaded.files, failure);
    throw failure;
  }
  const saved = await ctx.supabase
    .from("company_settings")
    .update({ ...brandSlotUpdate(slot, published.id), updated_by: ctx.user.id })
    .eq("id", true)
    .select("id");
  const failure =
    saved.error !== null
      ? saved.error
      : saved.data.length !== 1
        ? new UploadError("not_allowed", `Only the owner can change the company ${label}.`)
        : null;
  if (failure !== null) {
    await discardAfterFailure(ctx, uploaded.files, failure);
    throw failure;
  }
  return published.id;
}
