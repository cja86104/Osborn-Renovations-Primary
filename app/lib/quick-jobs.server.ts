/**
 * Quick jobs on the server (Phase 5B): the customer's page behind its link, Pay, and changing a total or calling a job
 * off, which close Stripe's page first. The link's key reaches Postgres only with the server key and is never logged.
 */
import { z } from "zod";
import type { ServerCtx } from "~/lib/auth/session.server";
import { getServerEnv } from "~/lib/env.server";
import { getCompanyPublic } from "~/lib/company.server";
import { charCount } from "~/lib/jobs";
import { customerArgs, JobActionError, jobActionErrorFor, type JobCustomerInput, type SavedJobSite } from "~/lib/jobs.server";
import { localInputToInstant } from "~/lib/leads";
import { qrCode } from "~/lib/qr.server";
import { readTotal, shapeQuickCard, shapeQuickPay, shapeQuickTake, takeScreen, TOTAL_WORDS, type PayCode, type QuickCard, type QuickPayPage, type QuickTake, type TakeAnswer, type TakeScreen } from "~/lib/quick-jobs";
import { stripeSettings, stripeStatus } from "~/lib/stripe/client.server";
import { closeCheckout, startAnswer, startOnlinePaymentWith, stripePorts, syncPayment, type PayWords, type StripePorts } from "~/lib/stripe/payments.server";
import { createSupabaseAdminClient, type AppSupabaseClient } from "~/lib/supabase/server.server";

const payKey = z.string().regex(/^[0-9a-f]{64}$/);

/**
 * The pay page is listed by no search engine and kept by no cache, and tells no other site its address. Not
 * `no-referrer`: with that a browser hides where a form was posted from, and the app refuses such a post.
 */
export const PAY_HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "same-origin" } as const;

const appOrigin = () => new URL(getServerEnv().PUBLIC_ORIGIN).origin;
/** The address the customer pays at. */
export const payLink = (key: string) => `${appOrigin()}/pay/${key}`;

function stripeNow(): StripePorts | null {
  const settings = stripeSettings();
  return settings === null ? null : stripePorts(createSupabaseAdminClient(), settings.client);
}

// ───────────────────────── Asking Stripe while someone waits ─────────────────────────

export type CheckLedger = {
  /** True when it is this caller's turn: at most once every 3 seconds, however many screens wait. */
  claim(payment: string): Promise<boolean>;
  note(payment: string, declined: boolean): Promise<void>;
};

/**
 * Asks Stripe about a payment under way instead of waiting for its message, and notes a declined card for every screen.
 * True when something new may be known. When Stripe doesn't answer, the ledger's answer stands.
 */
export async function checkQuickPaymentWith(ledger: CheckLedger, stripe: StripePorts, payment: string, now: Date): Promise<boolean> {
  try {
    if (!(await ledger.claim(payment))) return false;
    await ledger.note(payment, (await syncPayment(stripe, payment, now)).declined);
    return true;
  } catch (error) {
    console.error(`Payment ${payment} couldn't be checked with Stripe: ${error instanceof Error ? error.name : "unknown"}`);
    return false;
  }
}

function checkLedger(admin: AppSupabaseClient): CheckLedger {
  return {
    async claim(payment) {
      const { data, error } = await admin.rpc("claim_payment_check", { p_payment: payment });
      if (error !== null) throw new Error(`claim a payment check: ${error.message}`);
      return data;
    },
    async note(payment, declined) {
      const { error } = await admin.rpc("note_payment_declined", { p_payment: payment, p_declined: declined });
      if (error !== null) throw new Error(`note a declined card: ${error.message}`);
    },
  };
}

/** Null while Stripe isn't connected. */
export function paymentCheck(): ((payment: string) => Promise<boolean>) | null {
  const settings = stripeSettings();
  if (settings === null) return null;
  const admin = createSupabaseAdminClient();
  return (payment) => checkQuickPaymentWith(checkLedger(admin), stripePorts(admin, settings.client), payment, new Date());
}

// ───────────────────────── The customer's page ─────────────────────────

/** The page behind a link, null when there is nothing to pay or show. Reading it never starts a payment. */
export async function quickPayPageWith(ports: { view(key: string): Promise<unknown>; check: ((payment: string) => Promise<boolean>) | null }, key: string): Promise<QuickPayPage | null> {
  if (!payKey.safeParse(key).success) return null;
  const read = async () => {
    const raw = await ports.view(key);
    return raw === null || raw === undefined ? null : shapeQuickPay(raw);
  };
  let view = await read();
  if (view !== null && view.livePayment !== null && ports.check !== null && (await ports.check(view.livePayment))) view = await read();
  if (view === null) return null;
  const { livePayment, ...page } = view;
  return { ...page, opened: livePayment !== null };
}

export function quickPayPage(key: string): Promise<QuickPayPage | null> {
  const admin = createSupabaseAdminClient();
  return quickPayPageWith(
    {
      async view(k) {
        const { data, error } = await admin.rpc("quick_pay_view", { p_key: k });
        if (error !== null) throw new Error(`read a pay page: ${error.message}`);
        return data;
      },
      check: paymentCheck(),
    },
    key,
  );
}

const WORDS: PayWords = {
  not_billable: "This can't be paid now. Reload the page, or call us.",
  paid: "This is already paid.",
  processing: "A payment is already on its way.",
  cards_off: "Cards can't be taken here right now. Please call us.",
  card_limit: "Cards can't be taken for this amount. Please call us.",
  not_online: "This amount can't be paid online. Please call us.",
  too_many: "That's a lot of tries in a few minutes. Wait ten minutes, then try again.",
  busy: "Someone else is paying this right now. Reload the page.",
};

/** Pay by card, for whoever holds the link: where to send them, or why not. */
export async function payQuickJob(key: string): Promise<{ url: string } | { refused: string }> {
  if (!payKey.safeParse(key).success) return { refused: WORDS.not_billable };
  const stripe = stripeNow();
  if (stripe === null) return { refused: WORDS.cards_off };
  const admin = createSupabaseAdminClient();
  return startOnlinePaymentWith(
    stripe,
    async () => {
      const { data, error } = await admin.rpc("start_quick_payment", { p_key: key });
      if (error !== null) throw new Error(`start a payment: ${error.message}`);
      return startAnswer(data);
    },
    appOrigin(),
    new Date(),
    WORDS,
  );
}

// ───────────────────────── Changing the total, calling it off ─────────────────────────

const setAnswer = z.union([
  z.object({ ok: z.literal(true) }),
  z.object({ ok: z.literal(false), reason: z.enum(["changed", "paid", "paying", "called_off"]) }),
]);
export type SetTotalAnswer = z.infer<typeof setAnswer>;

/** Closes the open page of a payment. `open` when Stripe can't: then nothing may change, since it could still be paid. */
async function closePage(stripe: StripePorts | null, payment: string): Promise<"closed" | "paid" | "open"> {
  if (stripe === null) return "open";
  try {
    return (await closeCheckout(stripe, payment)) === "closed" ? "closed" : "paid";
  } catch (error) {
    console.error(`The page of payment ${payment} couldn't be closed: ${error instanceof Error ? error.name : "unknown"}`);
    return "open";
  }
}

/** Sets a total, closing the page the customer has open first. Postgres has the last word on both tries. */
export async function changeTotalWith(ledger: { set(): Promise<SetTotalAnswer>; live(): Promise<string | null> }, stripe: StripePorts | null): Promise<SetTotalAnswer> {
  const answer = await ledger.set();
  if (answer.ok || answer.reason !== "paying") return answer;
  const payment = await ledger.live();
  if (payment !== null) {
    const closed = await closePage(stripe, payment);
    if (closed !== "closed") return { ok: false, reason: closed === "paid" ? "paid" : "paying" };
  }
  return ledger.set();
}

export async function closeThenCallOffWith(ledger: { live(): Promise<string | null>; callOff(): Promise<void> }, stripe: StripePorts | null): Promise<"done" | "paid" | "paying"> {
  const payment = await ledger.live();
  if (payment !== null) {
    const closed = await closePage(stripe, payment);
    if (closed !== "closed") return closed === "paid" ? "paid" : "paying";
  }
  await ledger.callOff();
  return "done";
}

function refusal(error: { code: string; message: string }): never {
  throw jobActionErrorFor(error) ?? new Error(error.message);
}

const livePayment = (ctx: ServerCtx, jobId: string) => async (): Promise<string | null> => {
  const { data, error } = await ctx.supabase.rpc("quick_live_payment", { p_job: jobId });
  if (error !== null) refusal(error);
  // The generated type says text, but it is null when no page is open.
  return z.uuid().nullable().parse(data);
};

/** `replaces`: the invoice the person was looking at, null when they saw no total. */
export function setQuickTotal(ctx: ServerCtx, input: { jobId: string; totalCents: number; replaces: string | null }): Promise<SetTotalAnswer> {
  return changeTotalWith(
    {
      async set() {
        const { data, error } = await ctx.supabase.rpc("set_quick_total", { p_job: input.jobId, p_total_cents: input.totalCents, p_replaces: input.replaces ?? undefined });
        if (error !== null) refusal(error);
        return setAnswer.parse(data);
      },
      live: livePayment(ctx, input.jobId),
    },
    stripeNow(),
  );
}

export async function callOffQuickJob(ctx: ServerCtx, jobId: string, reason: string): Promise<void> {
  const done = await closeThenCallOffWith(
    {
      live: livePayment(ctx, jobId),
      async callOff() {
        const { error } = await ctx.supabase.rpc("call_off_quick_job", { p_job: jobId, p_reason: reason });
        if (error !== null) refusal(error);
      },
    },
    stripeNow(),
  );
  if (done === "paid") throw new JobActionError("refused", "This was just paid, so it can't be called off.");
  if (done === "paying") throw new JobActionError("refused", "The customer has the payment page open, and it couldn't be closed. Try again in a moment.");
}

// ───────────────────────── Making one, moving it, the office's card ─────────────────────────

/** A typed total in cents, within Stripe's limits. */
export const totalText = z.string({ error: TOTAL_WORDS }).transform((text, ctx) => {
  const cents = readTotal(text);
  if (cents !== null) return cents;
  ctx.addIssue({ code: "custom", message: TOTAL_WORDS });
  return z.NEVER;
});

const WHEN = "Pick a day and time.";
/** A day and time as the form's two boxes send them; `whenInstant` reads them in the company's time zone. */
export const whenSchema = z.object({ day: z.iso.date({ error: WHEN }), time: z.string({ error: WHEN }).regex(/^\d{2}:\d{2}(:\d{2})?$/, { error: WHEN }) });
export function whenInstant(when: z.infer<typeof whenSchema>, timeZone: string): string {
  const instant = localInputToInstant(`${when.day}T${when.time.slice(0, 5)}`, timeZone);
  if (instant === null) throw new JobActionError("refused", WHEN);
  return instant;
}

const NAME = "Say what's wrong, in up to 120 characters.";
/** The form's own boxes; the customer, address and details have their schemas already (jobs.server, job-site.server). */
export const quickJobSchema = z.object({
  name: z.string({ error: NAME }).trim().min(1, { error: NAME }).refine((v) => charCount(v) <= 120, { error: NAME }),
  going: z.array(z.uuid({ error: "Pick who's going from the list." })),
  total: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), totalText.optional()),
});

/** Makes a quick job in one transaction (create_quick_job, 0054) and answers its id. */
export async function createQuickJob(
  ctx: ServerCtx,
  input: { name: string; scheduledAt: string; going: string[]; totalCents: number | null; workDetails: string | null; customer: JobCustomerInput; site: SavedJobSite },
): Promise<{ id: string }> {
  const { data, error } = await ctx.supabase.rpc("create_quick_job", {
    p_name: input.name,
    p_site: input.site,
    p_scheduled_at: input.scheduledAt,
    p_going: input.going,
    p_total_cents: input.totalCents ?? undefined,
    p_work_details: input.workDetails ?? undefined,
    ...customerArgs(input.customer),
  });
  if (error !== null) refusal(error);
  const made = await ctx.supabase.from("quick_jobs").select("job_id").eq("job_id", data).maybeSingle();
  if (made.error !== null) throw new Error(`read a new quick job: ${made.error.message}`);
  if (made.data === null) throw new JobActionError("refused", "Nothing was saved. Try again.");
  return { id: made.data.job_id };
}

export async function moveQuickJob(ctx: ServerCtx, jobId: string, scheduledAt: string): Promise<void> {
  const { error } = await ctx.supabase.rpc("move_quick_job", { p_job: jobId, p_scheduled_at: scheduledAt });
  if (error !== null) refusal(error);
  const saved = await ctx.supabase.from("quick_jobs").select("scheduled_at").eq("job_id", jobId).maybeSingle();
  if (saved.error !== null) throw new Error(`read a quick job's time: ${saved.error.message}`);
  if (saved.data === null || Date.parse(saved.data.scheduled_at) !== Date.parse(scheduledAt)) throw new JobActionError("refused", "Nothing was saved. Try again.");
}

/** Active crew leads and crew, who can be sent. */
export async function crewToSend(ctx: ServerCtx): Promise<{ id: string; name: string; role: "crew_lead" | "crew" }[]> {
  const { data, error } = await ctx.supabase.from("profiles").select("id, display_name, role").in("role", ["crew_lead", "crew"]).eq("status", "active").order("display_name");
  if (error !== null) throw new Error(`list crew: ${error.message}`);
  return data.map((p) => ({ id: p.id, name: p.display_name, role: p.role === "crew_lead" ? "crew_lead" : "crew" }));
}

/** The job panel's Quick job card, null for any other job. `paidAt`: when its last card payment went through. */
export async function quickJobCard(ctx: ServerCtx, jobId: string): Promise<{ card: QuickCard; paidAt: string | null } | null> {
  const { data, error } = await ctx.supabase.rpc("quick_job_card", { p_job: jobId });
  if (error !== null) throw new Error(`read a quick job: ${error.message}`);
  if (data === null) return null;
  const card = shapeQuickCard(data);
  const paid = card.total?.payments.filter((p) => p.status === "succeeded").at(-1);
  if (paid === undefined || paid.method !== "card") return { card, paidAt: null };
  const at = await ctx.supabase.from("payments").select("succeeded_at").eq("id", paid.id).maybeSingle();
  if (at.error !== null) throw new Error(`read when a payment arrived: ${at.error.message}`);
  return { card, paidAt: at.data?.succeeded_at ?? null };
}

/** Why a total wasn't set, in words. */
export const TOTAL_REFUSALS: Record<Extract<SetTotalAnswer, { ok: false }>["reason"], string> = {
  changed: "Someone else just set another total. Check it before you change it.",
  paid: "This was just paid, so the total can't change.",
  paying: "The customer has the payment page open, and it couldn't be closed. Try again in a moment.",
  called_off: "This job was called off.",
};

// ───────────────────────── Take payment and Today ─────────────────────────

const payCode = (key: string): PayCode => {
  const link = payLink(key);
  return { link, ...qrCode(link) };
};

/** Null when this person may not take this job's payment. While a page is open it asks Stripe, then reads again. */
export async function takeScreenWith(
  ports: { read(): Promise<unknown>; check: ((payment: string) => Promise<boolean>) | null },
  o: { online: boolean; timeZone(): Promise<string>; code(key: string): PayCode },
): Promise<TakeScreen | null> {
  // The time belongs to the read, so a slow answer is never taken for a newer one.
  const read = async () => {
    const now = new Date();
    const raw = await ports.read();
    return raw === null || raw === undefined ? null : { now, take: shapeQuickTake(raw) };
  };
  let got = await read();
  const payment = got?.take.total?.livePayment ?? null;
  if (payment !== null && ports.check !== null && (await ports.check(payment))) got = await read();
  if (got === null) return null;
  // Only a paid job's words need the company's time zone; the screen asks every few seconds until then.
  const timeZone = got.take.total?.state === "paid" ? await o.timeZone() : "UTC";
  return takeScreen(got.take, { online: o.online, timeZone, now: got.now, code: (key) => o.code(key) });
}

/** What `quick_job_for_taker` answers, null for anyone who may not take this job's payment. */
async function readTake(ctx: ServerCtx, jobId: string): Promise<unknown> {
  if (!z.uuid().safeParse(jobId).success) return null;
  const { data, error } = await ctx.supabase.rpc("quick_job_for_taker", { p_job: jobId });
  if (error?.code === "42501") return null;
  if (error !== null) throw new Error(`read a quick job to take its payment: ${error.message}`);
  return data;
}

export function takePaymentScreen(ctx: ServerCtx, jobId: string): Promise<TakeScreen | null> {
  return takeScreenWith(
    { read: () => readTake(ctx, jobId), check: paymentCheck() },
    { online: stripeStatus().state === "on", timeZone: async () => (await getCompanyPublic(ctx.supabase))?.timezone ?? "UTC", code: payCode },
  );
}

/** The page: its first screen, and the office's phone (none set: nothing offers to call). */
export async function takePaymentPage(ctx: ServerCtx, jobId: string): Promise<{ screen: TakeScreen; phone: string | null } | null> {
  const [screen, company] = await Promise.all([takePaymentScreen(ctx, jobId), getCompanyPublic(ctx.supabase)]);
  if (screen === null) return null;
  const phone = company?.phone?.trim() ?? "";
  return { screen, phone: phone === "" ? null : phone };
}

/** A total from Take payment. `replaces`: the invoice on the screen it was typed on, null when there was none. */
export const takeTotalSchema = z.object({ cents: z.int().min(50).max(99_999_999), replaces: z.uuid().nullable() });

/** Sets the total and answers with the screen as it now stands, so a refusal shows what is true instead. */
export async function takePaymentTotal(ctx: ServerCtx, jobId: string, input: z.infer<typeof takeTotalSchema>): Promise<TakeAnswer> {
  let refused: string | null = null;
  try {
    const answer = await setQuickTotal(ctx, { jobId, totalCents: input.cents, replaces: input.replaces });
    if (!answer.ok) refused = TOTAL_REFUSALS[answer.reason];
  } catch (error) {
    // Taken off the job meanwhile: the read below answers nothing, and the screen leaves.
    if (!(error instanceof JobActionError)) throw error;
    refused = error.message;
  }
  const screen = await takePaymentScreen(ctx, jobId);
  return screen === null ? { kind: "gone" } : { kind: "screen", screen, refused };
}

/** Today's quick jobs still to do, soonest first; for crew only. */
export async function myQuickJobs(ctx: ServerCtx): Promise<QuickTake[]> {
  const { data, error } = await ctx.supabase.rpc("my_quick_jobs");
  if (error !== null) throw new Error(`list quick jobs: ${error.message}`);
  return z.array(z.unknown()).parse(data).map(shapeQuickTake);
}

/** One quick job for Today, also once it is finished or called off; null for any other job. */
export async function quickJobToday(ctx: ServerCtx, jobId: string): Promise<QuickTake | null> {
  const raw = await readTake(ctx, jobId);
  return raw === null ? null : shapeQuickTake(raw);
}
