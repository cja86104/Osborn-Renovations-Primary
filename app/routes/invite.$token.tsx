import { data, Form, redirect, useActionData, useNavigation } from "react-router";
import { z } from "zod";
import { AuthFrame, FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { findOpenInvitation } from "~/lib/auth/invitations.server";
import { maskEmail } from "~/lib/auth/mask-email";
import { roleLabel } from "~/lib/auth/roles";
import { signOutThisDevice } from "~/lib/auth/session.server";
import { hashInvitationToken } from "~/lib/auth/tokens.server";
import { getCompanyDisplayName } from "~/lib/company.server";
import { getServerEnv } from "~/lib/env.server";
import { createSupabaseServerClient } from "~/lib/supabase/server.server";
import type { Route } from "./+types/invite.$token";

export function meta({ loaderData }: Route.MetaArgs) {
  return [
    { title: loaderData.companyName !== null ? `Invitation · ${loaderData.companyName}` : "Invitation" },
    { name: "robots", content: "noindex" },
  ];
}

type InviteView =
  | { status: "invalid" }
  | { status: "needs-sign-in"; displayName: string; roleLabel: string; maskedEmail: string }
  | { status: "wrong-account"; maskedEmail: string; signedInAs: string }
  | { status: "ready"; displayName: string; roleLabel: string };

export async function loader({ request, params }: Route.LoaderArgs) {
  const { supabase, headers } = createSupabaseServerClient(request);
  const companyName = await getCompanyDisplayName(supabase);
  const tokenHash = hashInvitationToken(params.token);
  const invitation = tokenHash === null ? null : await findOpenInvitation(tokenHash);

  let view: InviteView;
  if (invitation === null) {
    view = { status: "invalid" };
  } else {
    const { data: auth } = await supabase.auth.getUser();
    const signedInEmail = auth.user?.email?.toLowerCase() ?? null;
    if (signedInEmail === null) {
      view = {
        status: "needs-sign-in",
        displayName: invitation.displayName,
        roleLabel: roleLabel(invitation.role),
        maskedEmail: maskEmail(invitation.email),
      };
    } else if (signedInEmail !== invitation.email) {
      view = { status: "wrong-account", maskedEmail: maskEmail(invitation.email), signedInAs: signedInEmail };
    } else {
      view = { status: "ready", displayName: invitation.displayName, roleLabel: roleLabel(invitation.role) };
    }
  }
  return data({ companyName, view }, { headers });
}

const actionSchema = z.object({ intent: z.enum(["send-link", "accept", "switch-account"]) });

type ActionResult = { error?: string; sent?: boolean };

const REDEEM_ERRORS: Record<string, string> = {
  "22023": "This invitation is no longer valid. Ask the office to send a new one.",
  "42501": "This invitation was sent to a different email address.",
};

export async function action({ request, params }: Route.ActionArgs) {
  const parsed = actionSchema.safeParse(Object.fromEntries(await request.formData()));
  if (!parsed.success) return data<ActionResult>({ error: "Something went wrong. Please try again." }, { status: 400 });

  const tokenHash = hashInvitationToken(params.token);
  const invitation = tokenHash === null ? null : await findOpenInvitation(tokenHash);
  const { supabase, headers } = createSupabaseServerClient(request);
  if (tokenHash === null || invitation === null) {
    return data<ActionResult>({ error: REDEEM_ERRORS["22023"] }, { status: 410, headers });
  }

  switch (parsed.data.intent) {
    case "send-link": {
      const redirectTo = `${getServerEnv().PUBLIC_ORIGIN}/auth/callback?next=${encodeURIComponent(`/invite/${params.token}`)}`;
      const { error } = await supabase.auth.signInWithOtp({
        email: invitation.email,
        options: { shouldCreateUser: true, emailRedirectTo: redirectTo },
      });
      if (error !== null) {
        const message =
          error.status === 429
            ? "Too many links requested. Wait a minute and try again."
            : "We couldn't send the link. Please try again.";
        return data<ActionResult>({ error: message }, { status: error.status === 429 ? 429 : 502, headers });
      }
      return data<ActionResult>({ sent: true }, { headers });
    }
    case "switch-account": {
      await signOutThisDevice(supabase);
      throw redirect(`/invite/${params.token}`, { headers });
    }
    case "accept": {
      const { error } = await supabase.rpc("redeem_invitation", { p_token_hash: tokenHash });
      if (error !== null) {
        const message = REDEEM_ERRORS[error.code] ?? "We couldn't accept the invitation. Please try again.";
        return data<ActionResult>({ error: message }, { status: 400, headers });
      }
      throw redirect("/office", { headers });
    }
  }
}

export default function Invite({ loaderData }: Route.ComponentProps) {
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const { view, companyName } = loaderData;

  return (
    <AuthFrame companyName={companyName}>
      {view.status === "invalid" && (
        <div className="flex flex-col gap-3">
          <h1 className="text-3xl">Invitation not valid</h1>
          <p className="text-ink-muted">
            This invitation has expired, was already used, or was replaced by a newer one. Ask the office to send a new
            invitation.
          </p>
        </div>
      )}

      {view.status === "needs-sign-in" && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <h1 className="text-3xl">Welcome, {view.displayName}</h1>
            <p className="text-ink-muted">
              You've been invited to join{companyName !== null ? ` ${companyName}` : ""} as {view.roleLabel.toLowerCase()}.
              We'll email a sign-in link to {view.maskedEmail} to confirm it's you.
            </p>
          </div>
          {result?.error !== undefined && <FormMessage tone="error">{result.error}</FormMessage>}
          {result?.sent === true ? (
            <FormMessage tone="info">
              Check your email for the sign-in link. Open it on this device to finish accepting.
            </FormMessage>
          ) : (
            <Form method="post">
              <input type="hidden" name="intent" value="send-link" />
              <Button type="submit" size="lg" className="w-full" disabled={busy}>
                {busy ? "Sending…" : "Email me a sign-in link"}
              </Button>
            </Form>
          )}
        </div>
      )}

      {view.status === "wrong-account" && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <h1 className="text-3xl">Different account</h1>
            <p className="text-ink-muted">
              You're signed in as {view.signedInAs}, but this invitation was sent to {view.maskedEmail}.
            </p>
          </div>
          <Form method="post">
            <input type="hidden" name="intent" value="switch-account" />
            <Button type="submit" variant="secondary" size="lg" className="w-full" disabled={busy}>
              Sign out and continue
            </Button>
          </Form>
        </div>
      )}

      {view.status === "ready" && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <h1 className="text-3xl">Accept invitation</h1>
            <p className="text-ink-muted">
              Join{companyName !== null ? ` ${companyName}` : ""} as {view.roleLabel.toLowerCase()}, {view.displayName}.
            </p>
          </div>
          {result?.error !== undefined && <FormMessage tone="error">{result.error}</FormMessage>}
          <Form method="post">
            <input type="hidden" name="intent" value="accept" />
            <Button type="submit" size="lg" className="w-full" disabled={busy}>
              {busy ? "Accepting…" : "Accept and continue"}
            </Button>
          </Form>
        </div>
      )}
    </AuthFrame>
  );
}
