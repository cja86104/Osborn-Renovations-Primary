/** Leads: stages, sources, reasons and small helpers shared by the screens and the server (Phase 2 spec §4–§7). Safe in the browser bundle. */

export const OPEN_LEAD_STAGES = ["new", "contacted", "site_visit", "estimating", "proposal_sent"] as const;
export type OpenLeadStage = (typeof OPEN_LEAD_STAGES)[number];
export type LeadStage = OpenLeadStage | "won" | "lost";

const STAGE_LABELS: Record<LeadStage, string> = {
  new: "New",
  contacted: "Contacted",
  site_visit: "Site visit",
  estimating: "Estimating",
  proposal_sent: "Proposal sent",
  won: "Won",
  lost: "Lost",
};

export function leadStageLabel(stage: LeadStage): string {
  return STAGE_LABELS[stage];
}

export function isLeadStage(value: string): value is LeadStage {
  return value in STAGE_LABELS;
}

export const LEAD_SOURCES = [
  { value: "referral", label: "Referral" },
  { value: "repeat_customer", label: "Repeat customer" },
  { value: "yard_sign_truck", label: "Yard sign or truck" },
  { value: "website", label: "Website" },
  { value: "other", label: "Other" },
] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number]["value"];

export const LOST_REASONS = [
  { value: "price", label: "Price" },
  { value: "went_elsewhere", label: "Went with someone else" },
  { value: "timing", label: "Timing" },
  { value: "not_a_fit", label: "Not a fit for us" },
  { value: "no_response", label: "No response" },
  { value: "other", label: "Other" },
] as const;
export type LostReason = (typeof LOST_REASONS)[number]["value"];

export function leadSourceLabel(source: string): string {
  return LEAD_SOURCES.find((s) => s.value === source)?.label ?? source;
}

export function lostReasonLabel(reason: string): string {
  return LOST_REASONS.find((r) => r.value === reason)?.label ?? reason;
}

/** US numbers as the 10 digits stored (customers.phone); null when it isn't a full US number. */
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return digits;
  if (digits.length === 11 && digits.startsWith("1")) return digits.slice(1);
  return null;
}

/** "(717) 555-0148" for stored US digits; anything else as stored. */
export function formatPhone(digits: string): string {
  return /^\d{10}$/.test(digits) ? `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}` : digits;
}

/** Lowercased and trimmed, as customers.email stores it; null when it doesn't look like an address. */
export function normalizeEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

/** The job name Win suggests (spec §7.5): the customer's last name and the job line, at most 160 characters. */
export function defaultJobName(customerName: string, description: string): string {
  const words = customerName.trim().split(/\s+/);
  const last = words[words.length - 1] ?? "";
  return `${last} ${description.trim()}`.trim().slice(0, 160);
}

export function isOverdue(due: string, now: Date): boolean {
  return new Date(due).getTime() < now.getTime();
}

/** The offset of `timeZone` from UTC at `at`, in minutes (New York in December: -300). */
function offsetMinutes(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
  const asUtc = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second"));
  return Math.round((asUtc - at.getTime()) / 60_000);
}

/**
 * A form's `datetime-local` value ("2026-12-11T10:00"), read in the company's timezone, as an ISO instant; null when
 * it isn't one. Two passes, so a time next to a daylight-saving change lands on the right side.
 */
export function localInputToInstant(local: string, timeZone: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (match === null) return null;
  const [, y, mo, d, h, mi] = match.map(Number);
  if (y === undefined || mo === undefined || d === undefined || h === undefined || mi === undefined) return null;
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  // A date or time that doesn't exist (Feb 31, month 13, 24:00) would roll over into another one: refuse it (deep review).
  const check = new Date(wall);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d || check.getUTCHours() !== h || check.getUTCMinutes() !== mi) {
    return null;
  }
  let instant = wall - offsetMinutes(new Date(wall), timeZone) * 60_000;
  instant = wall - offsetMinutes(new Date(instant), timeZone) * 60_000;
  return new Date(instant).toISOString();
}

/** An instant as a `datetime-local` value in the company's timezone. */
export function instantToLocalInput(iso: string, timeZone: string): string {
  const at = new Date(iso);
  const shifted = new Date(at.getTime() + offsetMinutes(at, timeZone) * 60_000);
  return shifted.toISOString().slice(0, 16);
}

/** "Mon 14": a visit's weekday and day in the company's timezone, as Site visits draws it (deep review). */
export function visitDayLabel(iso: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", day: "numeric" }).formatToParts(new Date(iso));
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("weekday")} ${part("day")}`;
}

/** How a lead's house got its pin, in the words the lead page shows (deep review). */
export function pinLabel(pinned: boolean, source: string | null): string {
  if (!pinned) return "No map pin yet";
  if (source === "address") return "Pinned from the address";
  if (source === "hand") return "Pinned by hand on the map";
  return "Pinned on the map";
}

/** Open leads per stage and how many next steps are overdue, over every open lead (no cap; deep review). */
export function leadCounts(
  rows: readonly { stage: string; next_step_due: string | null }[],
  now: Date,
): { byStage: { stage: OpenLeadStage; count: number }[]; overdue: number } {
  return {
    byStage: OPEN_LEAD_STAGES.map((stage) => ({ stage, count: rows.filter((r) => r.stage === stage).length })),
    overdue: rows.filter((r) => r.next_step_due !== null && isOverdue(r.next_step_due, now)).length,
  };
}

/** "Thu Dec 10, 2:00 PM" in the company's timezone (the database writes activity times the same way). */
export function formatLeadTime(iso: string, timeZone: string): string {
  const at = new Date(iso);
  const day = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" }).format(at);
  const time = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(at);
  return `${day.replace(",", "")}, ${time}`;
}

/** Directions to an address in Google Maps; one link for every device (spec §7.6). The unit line is left out. */
export function directionsUrl(site: { address_line1: string | null; address_line2: string | null; city: string | null; region: string | null; postal_code: string | null }): string {
  const stateZip = [site.region, site.postal_code].filter((p): p is string => p !== null && p !== "").join(" ");
  const line = [site.address_line1, site.city, stateZip].filter((p): p is string => p !== null && p !== "").join(", ");
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(line)}`;
}

/** A tel: link for stored digits (US numbers get +1). */
export function telUrl(digits: string): string {
  return /^\d{10}$/.test(digits) ? `tel:+1${digits}` : `tel:+${digits}`;
}
