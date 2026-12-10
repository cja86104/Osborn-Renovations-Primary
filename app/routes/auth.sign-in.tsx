import { data, Form, Link, redirect, useActionData, useNavigation } from "react-router";
import { z } from "zod";
import { Wordmark } from "~/components/brand/Wordmark";
import { FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { PasswordInput } from "~/components/ui/password-input";
import { Label } from "~/components/ui/label";
import { safeRedirectPath } from "~/lib/auth/redirects";
import { signOutThisDevice } from "~/lib/auth/session.server";
import { signInMethodAllowed } from "~/lib/auth/sign-in-method";
import { getBrand } from "~/lib/brand.server";
import { getServerEnv } from "~/lib/env.server";
import { signInMethodParam } from "~/lib/search-params";
import { createSupabaseServerClient } from "~/lib/supabase/server.server";
import type { Route } from "./+types/auth.sign-in";

/** After sign-in with no page to return to: "/" sends each person to their own area. */
const HOME = "/";

const REASONS = {
  inactive: "This account isn't active. Contact the office if you think that's a mistake.",
  "link-expired": "That sign-in link has expired or was already used. Request a new one below.",
  "email-link": "Homeowners and trade partners sign in with an email link. Request one below.",
} as const;

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData.brand !== null ? `Sign in · ${loaderData.brand.name}` : "Sign in" }];
}

export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const next = safeRedirectPath(url.searchParams.get("next"), HOME);
  const { supabase, headers } = createSupabaseServerClient(request);
  const { data: auth } = await supabase.auth.getUser();
  if (auth.user !== null) {
    const { data: profile } = await supabase.from("profiles").select("id").eq("id", auth.user.id).maybeSingle();
    if (profile !== null) throw redirect(next, { headers });
  }
  const reasonParam = url.searchParams.get("reason");
  const reason =
    reasonParam === "inactive" || reasonParam === "link-expired" || reasonParam === "email-link" ? REASONS[reasonParam] : null;
  const method = signInMethodParam(url);
  return data({ brand: await getBrand(supabase), next, reason, method }, { headers });
}

const passwordSchema = z.object({
  intent: z.literal("password"),
  email: z.email().trim().toLowerCase(),
  password: z.string().min(1).max(200),
  next: z.string().max(500),
});
const linkSchema = z.object({
  intent: z.literal("link"),
  email: z.email().trim().toLowerCase(),
  next: z.string().max(500),
});

type ActionResult = { form: "password" | "link"; error?: string; sent?: boolean };

export async function action({ request }: Route.ActionArgs) {
  const formData = Object.fromEntries(await request.formData());
  const parsed = z.discriminatedUnion("intent", [passwordSchema, linkSchema]).safeParse(formData);
  if (!parsed.success) {
    const form = formData.intent === "link" ? "link" : "password";
    return data<ActionResult>({ form, error: "Enter a valid email address." }, { status: 400 });
  }
  const input = parsed.data;
  const next = safeRedirectPath(input.next, HOME);
  const { supabase, headers } = createSupabaseServerClient(request);

  if (input.intent === "password") {
    const { data: signedIn, error } = await supabase.auth.signInWithPassword({ email: input.email, password: input.password });
    if (error !== null) {
      const message =
        error.status === 429
          ? "Too many attempts. Wait a minute and try again."
          : "That email and password don't match an active account.";
      return data<ActionResult>({ form: "password", error: message }, { status: 400, headers });
    }
    // Passwords are for staff. Homeowners and subs who somehow have one still sign in by email link.
    // my_account() answers whatever the sign-in method; the profiles policy would hide a refused session's row.
    const { data: accounts, error: accountError } = await supabase.rpc("my_account");
    if (accountError !== null) throw accountError;
    const profile = accounts.find((a) => a.id === signedIn.user.id) ?? null;
    if (profile !== null && !signInMethodAllowed(profile.role, ["password"])) {
      await signOutThisDevice(supabase);
      return data<ActionResult>({ form: "password", error: REASONS["email-link"] }, { status: 400, headers });
    }
    throw redirect(next, { headers });
  }

  const redirectTo = `${getServerEnv().PUBLIC_ORIGIN}/auth/callback?next=${encodeURIComponent(next)}`;
  const { error } = await supabase.auth.signInWithOtp({
    email: input.email,
    options: { shouldCreateUser: false, emailRedirectTo: redirectTo },
  });
  if (error !== null && error.status === 429) {
    return data<ActionResult>(
      { form: "link", error: "Too many links requested. Wait a minute and try again." },
      { status: 429, headers },
    );
  }
  if (error !== null) {
    // The visitor still gets the same answer (so the form can't reveal who has an account), but a real failure
    // — such as email delivery being down — is recorded for us. No address or message body is logged.
    console.error("sign-in link request failed", { status: error.status, code: error.code });
  }
  // Same answer whether or not the address has an account, so the form can't be used to discover accounts.
  return data<ActionResult>({ form: "link", sent: true }, { headers });
}

/** The envelope on the primary button (locked sign-in mockup). */
function EnvelopeIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-6 shrink-0" aria-hidden="true" focusable="false">
      <rect x="3" y="5.5" width="18" height="13" rx="1" fill="none" stroke="var(--color-accent)" strokeWidth="1.6" />
      <path d="m3.5 6.5 8.5 6.5 8.5-6.5" fill="none" stroke="var(--color-accent)" strokeWidth="1.6" />
    </svg>
  );
}

/**
 * Sign-in (locked mockup): the company's picture and wordmark on navy beside a paper form. The email link comes
 * first, for everyone; staff open the password form through "Staff password sign-in".
 */
export default function SignIn({ loaderData }: Route.ComponentProps) {
  const { brand, next, reason, method } = loaderData;
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const busyIntent = navigation.state !== "idle" ? navigation.formData?.get("intent") : null;
  const showPassword = method === "password" || result?.form === "password";
  const keep = (extra: Record<string, string>) => {
    const params = new URLSearchParams(extra);
    if (next !== HOME) params.set("next", next);
    const query = params.toString();
    return query === "" ? "/auth/sign-in" : `/auth/sign-in?${query}`;
  };

  return (
    <main data-theme="daylight" className="grid min-h-dvh bg-brand lg:grid-cols-2">
      {/* Phones: the wordmark on its own navy band with the picture below it (locked mockup). Desktop: the
          wordmark over the picture, which fills the column. */}
      <div className="relative flex flex-col overflow-hidden bg-brand lg:min-h-dvh">
        <div className="relative z-[1] p-6 pt-[max(1.5rem,env(safe-area-inset-top))] lg:p-12">
          {brand !== null && <Wordmark brand={brand} surface="dark" size="lg" className="text-brand-ink" />}
        </div>
        {brand !== null && brand.signInImage !== null && (
          <div className="relative h-56 sm:h-72 lg:absolute lg:inset-0 lg:h-auto">
            <img data-sign-in-picture="" src={brand.signInImage} alt="" className="absolute inset-0 size-full object-cover" />
            {/* Keeps the wordmark readable over any picture on desktop. */}
            <div aria-hidden="true" className="absolute inset-x-0 top-0 hidden h-48 bg-linear-to-b from-brand/90 via-brand/55 to-transparent lg:block" />
          </div>
        )}
      </div>

      <div
        className="flex flex-col justify-center bg-paper px-6 pt-10 pb-[max(2.5rem,env(safe-area-inset-bottom))] sm:px-10 lg:px-16"
        style={{ clipPath: "polygon(0 0, calc(100% - 48px) 0, 100% 48px, 100% 100%, 0 100%)" }}
      >
        <div className="mx-auto flex w-full max-w-md flex-col gap-6">
          <div className="flex flex-col gap-4 border-b border-accent pb-5">
            <h1 className="m-0 font-heading text-6xl leading-none font-normal text-ink italic lg:text-7xl">Sign in</h1>
          </div>

          {reason !== null && <FormMessage tone="info">{reason}</FormMessage>}

          {showPassword ? (
            <Form method="post" className="flex flex-col gap-4">
              <input type="hidden" name="intent" value="password" />
              <input type="hidden" name="next" value={next} />
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="password-email">Email</Label>
                <Input id="password-email" name="email" type="email" autoComplete="email" inputMode="email" required />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="password">Password</Label>
                <PasswordInput id="password" name="password" autoComplete="current-password" required />
              </div>
              {result?.form === "password" && result.error !== undefined && <FormMessage tone="error">{result.error}</FormMessage>}
              <Button type="submit" size="lg" disabled={busyIntent === "password"}>
                {busyIntent === "password" ? "Signing in…" : "Sign in"}
              </Button>
              <Link to={keep({})} className="inline-flex min-h-11 items-center text-[17px] text-ink underline underline-offset-4">
                Use an email link instead
              </Link>
            </Form>
          ) : (
            <Form method="post" className="flex flex-col gap-4">
              <input type="hidden" name="intent" value="link" />
              <input type="hidden" name="next" value={next} />
              <p className="m-0 text-xl text-ink">Enter your email to receive a sign-in link.</p>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="link-email">Email address</Label>
                <Input id="link-email" name="email" type="email" autoComplete="email" inputMode="email" required />
              </div>
              {result?.form === "link" && result.error !== undefined && <FormMessage tone="error">{result.error}</FormMessage>}
              {result?.form === "link" && result.sent === true && (
                <FormMessage tone="info">
                  If that address has an account, a sign-in link is on its way. It works once and expires within an hour.
                </FormMessage>
              )}
              <Button type="submit" size="lg" className="min-h-14 gap-3 text-lg" disabled={busyIntent === "link"}>
                <EnvelopeIcon />
                {busyIntent === "link" ? "Sending…" : "Email me a sign-in link"}
              </Button>
              <p className="m-0 text-[15px] text-ink-muted">For homeowners, trade partners, and staff.</p>
              <div className="border-t border-accent pt-5">
                <Link
                  to={keep({ method: "password" })}
                  className="inline-flex min-h-11 items-center gap-2 text-lg font-semibold text-ink no-underline hover:text-accent"
                >
                  Staff password sign-in <span aria-hidden="true">→</span>
                </Link>
              </div>
            </Form>
          )}
        </div>
      </div>
    </main>
  );
}
