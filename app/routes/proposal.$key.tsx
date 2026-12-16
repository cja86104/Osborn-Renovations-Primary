import { data, Form, redirect, useActionData, useNavigation } from "react-router";
import { z } from "zod";
import { AuthFrame, FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { maskEmail } from "~/lib/auth/mask-email";
import { signOutThisDevice } from "~/lib/auth/session.server";
import { getCompanyDisplayName } from "~/lib/company.server";
import { getServerEnv } from "~/lib/env.server";
import { findProposalByKey, redeemProposalLink, ProposalError } from "~/lib/proposals.server";
import { createSupabaseServerClient } from "~/lib/supabase/server.server";
import type { Route } from "./+types/proposal.$key";

/**
 * A proposal's link (Phase 3B). Signed out: we email a sign-in link to the proposal's address, as invitations do.
 * Signed in as that address: the link is opened (redeem_proposal_link makes a homeowner login for a new sign-in)
 * and the homeowner goes straight to the proposal. Any other account is asked to switch.
 */
export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData.companyName !== null ? `Your proposal · ${loaderData.companyName}` : "Your proposal" }, { name: "robots", content: "noindex" }];
}

type View = { status: "invalid" } | { status: "needs-sign-in"; title: string; customerName: string; maskedEmail: string } | { status: "wrong-account"; maskedEmail: string; signedInAs: string } | { status: "error"; message: string };

export async function loader({ request, params }: Route.LoaderArgs) {
  const { supabase, headers } = createSupabaseServerClient(request);
  const companyName = await getCompanyDisplayName(supabase);
  const proposal = await findProposalByKey(params.key);
  let view: View;
  if (proposal === null) {
    view = { status: "invalid" };
  } else {
    // Before an account exists there is no session to check against Postgres; the email decides, as for invitations.
    const { data: auth } = await supabase.auth.getUser();
    const signedInEmail = auth.user?.email?.toLowerCase() ?? null;
    if (signedInEmail === null) {
      view = { status: "needs-sign-in", title: proposal.title, customerName: proposal.customerName, maskedEmail: maskEmail(proposal.email) };
    } else if (signedInEmail !== proposal.email) {
      view = { status: "wrong-account", maskedEmail: maskEmail(proposal.email), signedInAs: signedInEmail };
    } else {
      try {
        const id = await redeemProposalLink(supabase, params.key);
        throw redirect(`/portal/proposals/${id}`, { headers });
      } catch (error) {
        if (error instanceof ProposalError) view = { status: "error", message: error.message };
        else throw error;
      }
    }
  }
  return data({ companyName, view }, { headers });
}

const actionSchema = z.object({ intent: z.enum(["send-link", "switch-account"]) });

export async function action({ request, params }: Route.ActionArgs) {
  const parsed = actionSchema.safeParse(Object.fromEntries(await request.formData()));
  const { supabase, headers } = createSupabaseServerClient(request);
  if (!parsed.success) return data({ error: "Something went wrong. Please try again." }, { status: 400, headers });
  const proposal = await findProposalByKey(params.key);
  if (proposal === null) return data({ error: "This proposal link is no longer valid." }, { status: 410, headers });
  if (parsed.data.intent === "switch-account") {
    await signOutThisDevice(supabase);
    throw redirect(`/proposal/${params.key}`, { headers });
  }
  const redirectTo = `${getServerEnv().PUBLIC_ORIGIN}/auth/callback?next=${encodeURIComponent(`/proposal/${params.key}`)}`;
  const { error } = await supabase.auth.signInWithOtp({ email: proposal.email, options: { shouldCreateUser: true, emailRedirectTo: redirectTo } });
  if (error !== null) {
    const message = error.status === 429 ? "Too many links requested. Wait a minute and try again." : "We couldn't send the link. Please try again.";
    return data({ error: message }, { status: error.status === 429 ? 429 : 502, headers });
  }
  return data({ sent: true }, { headers });
}

export default function ProposalLink({ loaderData }: Route.ComponentProps) {
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const { view, companyName } = loaderData;
  const error = result !== undefined && "error" in result ? result.error : undefined;
  const sent = result !== undefined && "sent" in result;

  return (
    <AuthFrame companyName={companyName}>
      {view.status === "invalid" && (
        <div className="flex flex-col gap-3">
          <h1 className="text-3xl">Link not valid</h1>
          <p className="text-ink-muted">This proposal link isn&apos;t valid. Ask the office to send it again.</p>
        </div>
      )}
      {view.status === "error" && (
        <div className="flex flex-col gap-3">
          <h1 className="text-3xl">Can&apos;t open this proposal</h1>
          <FormMessage tone="error">{view.message}</FormMessage>
        </div>
      )}
      {view.status === "needs-sign-in" && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <h1 className="text-3xl">Your proposal{companyName !== null ? ` from ${companyName}` : ""}</h1>
            <p className="text-ink-muted">
              {view.title}, for {view.customerName}. To keep it private, we&apos;ll email a sign-in link to {view.maskedEmail}.
            </p>
          </div>
          {error !== undefined && <FormMessage tone="error">{error}</FormMessage>}
          {sent ? (
            <FormMessage tone="info">Check your email for the sign-in link. Open it on this device to see your proposal.</FormMessage>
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
              You&apos;re signed in as {view.signedInAs}, but this proposal was sent to {view.maskedEmail}.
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
    </AuthFrame>
  );
}
