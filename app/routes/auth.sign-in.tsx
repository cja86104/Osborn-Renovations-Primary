import { data, Form, redirect, useActionData, useNavigation } from "react-router";
import { z } from "zod";
import { AuthFrame, FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { safeRedirectPath } from "~/lib/auth/redirects";
import { signOutThisDevice } from "~/lib/auth/session.server";
import { signInMethodAllowed } from "~/lib/auth/sign-in-method";
import { getCompanyDisplayName } from "~/lib/company.server";
import { getServerEnv } from "~/lib/env.server";
import { createSupabaseServerClient } from "~/lib/supabase/server.server";
import type { Route } from "./+types/auth.sign-in";

const HOME = "/office";

const REASONS = {
  inactive: "This account isn't active. Contact the office if you think that's a mistake.",
  "link-expired": "That sign-in link has expired or was already used. Request a new one below.",
  "email-link": "Homeowners and trade partners sign in with an email link. Request one below.",
} as const;

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData.companyName !== null ? `Sign in · ${loaderData.companyName}` : "Sign in" }];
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
  return data({ companyName: await getCompanyDisplayName(supabase), next, reason }, { headers });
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

export default function SignIn({ loaderData }: Route.ComponentProps) {
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const busyIntent = navigation.state !== "idle" ? navigation.formData?.get("intent") : null;

  return (
    <AuthFrame companyName={loaderData.companyName}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl">Sign in</h1>
          <p className="text-[15px] text-ink-muted">Staff can use a password or an email link.</p>
        </div>

        {loaderData.reason !== null && <FormMessage tone="info">{loaderData.reason}</FormMessage>}

        <Form method="post" className="flex flex-col gap-4">
          <input type="hidden" name="intent" value="password" />
          <input type="hidden" name="next" value={loaderData.next} />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="password-email">Email</Label>
            <Input id="password-email" name="email" type="email" autoComplete="email" inputMode="email" required />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="password">Password</Label>
            <Input id="password" name="password" type="password" autoComplete="current-password" required />
          </div>
          {result?.form === "password" && result.error !== undefined && (
            <FormMessage tone="error">{result.error}</FormMessage>
          )}
          <Button type="submit" size="lg" disabled={busyIntent === "password"}>
            {busyIntent === "password" ? "Signing in…" : "Sign in"}
          </Button>
        </Form>

        <div className="flex items-center gap-3 text-sm text-ink-muted" aria-hidden="true">
          <span className="h-px flex-1 bg-line" />
          or
          <span className="h-px flex-1 bg-line" />
        </div>

        <Form method="post" className="flex flex-col gap-4">
          <input type="hidden" name="intent" value="link" />
          <input type="hidden" name="next" value={loaderData.next} />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="link-email">Email me a sign-in link</Label>
            <p className="text-sm text-ink-muted">Homeowners and trade partners sign in this way.</p>
            <Input id="link-email" name="email" type="email" autoComplete="email" inputMode="email" required />
          </div>
          {result?.form === "link" && result.error !== undefined && <FormMessage tone="error">{result.error}</FormMessage>}
          {result?.form === "link" && result.sent === true && (
            <FormMessage tone="info">
              If that address has an account, a sign-in link is on its way. It works once and expires within an hour.
            </FormMessage>
          )}
          <Button type="submit" variant="secondary" size="lg" disabled={busyIntent === "link"}>
            {busyIntent === "link" ? "Sending…" : "Send link"}
          </Button>
        </Form>
      </div>
    </AuthFrame>
  );
}
