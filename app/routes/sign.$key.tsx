import { data, Form, redirect, useActionData, useNavigation } from "react-router";
import { z } from "zod";
import { AuthFrame, FormMessage } from "~/components/shell/AuthFrame";
import { Button } from "~/components/ui/button";
import { maskEmail } from "~/lib/auth/mask-email";
import { signOutThisDevice } from "~/lib/auth/session.server";
import { getCompanyDisplayName } from "~/lib/company.server";
import { ContractError, findSigningRequestByKey, loadContractForSigner, redeemSigningLink } from "~/lib/contracts.server";
import { getServerEnv } from "~/lib/env.server";
import { createSupabaseServerClient } from "~/lib/supabase/server.server";
import type { Route } from "./+types/sign.$key";

/**
 * A homeowner's own signing link (Phase 4 spec §8), as a proposal's link: signed out, we email a sign-in link to the
 * signer's address; signed in as that address, the link is opened (redeem_signing_link makes a homeowner login for a
 * new sign-in) and they go straight to the contract. Any other account is told the link is for someone else.
 */
export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: loaderData.companyName !== null ? `Your contract · ${loaderData.companyName}` : "Your contract" }, { name: "robots", content: "noindex" }];
}

type View =
  | { status: "invalid" }
  | { status: "needs-sign-in"; title: string; maskedEmail: string }
  | { status: "wrong-account"; maskedEmail: string; signedInAs: string }
  | { status: "voided" }
  | { status: "error"; message: string };

export async function loader({ request, params }: Route.LoaderArgs) {
  const { supabase, headers } = createSupabaseServerClient(request);
  const companyName = await getCompanyDisplayName(supabase);
  const signing = await findSigningRequestByKey(params.key);
  let view: View;
  if (signing === null) {
    view = { status: "invalid" };
  } else {
    // Before an account exists there is no session to check against Postgres; the email decides, as for proposals.
    const { data: auth } = await supabase.auth.getUser();
    const signedInEmail = auth.user?.email?.toLowerCase() ?? null;
    if (signedInEmail === null) {
      view = { status: "needs-sign-in", title: signing.address === null ? signing.title : `${signing.title} · ${signing.address}`, maskedEmail: maskEmail(signing.email) };
    } else if (signedInEmail !== signing.email) {
      view = { status: "wrong-account", maskedEmail: maskEmail(signing.email), signedInAs: signedInEmail };
    } else {
      view = await open(supabase, params.key, headers);
    }
  }
  return data({ companyName, view }, { headers });
}

/** Opens the link and goes to its contract; a link voided before it was ever opened has no page to go to. */
async function open(supabase: Parameters<typeof redeemSigningLink>[0], key: string, headers: Headers): Promise<View> {
  let redeemed: Awaited<ReturnType<typeof redeemSigningLink>>;
  try {
    redeemed = await redeemSigningLink(supabase, key);
  } catch (error) {
    if (error instanceof ContractError) return { status: "error", message: error.message };
    throw error;
  }
  let contractId: string;
  try {
    contractId = (await loadContractForSigner({ supabase }, redeemed.requestId)).contractId;
  } catch (error) {
    if (!(error instanceof ContractError)) throw error;
    return redeemed.voided ? { status: "voided" } : { status: "error", message: error.message };
  }
  throw redirect(`/portal/contracts/${contractId}?request=${redeemed.requestId}`, { headers });
}

const actionSchema = z.object({ intent: z.enum(["send-link", "switch-account"]) });

export async function action({ request, params }: Route.ActionArgs) {
  const parsed = actionSchema.safeParse(Object.fromEntries(await request.formData()));
  const { supabase, headers } = createSupabaseServerClient(request);
  if (!parsed.success) return data({ error: "Something went wrong. Please try again." }, { status: 400, headers });
  const signing = await findSigningRequestByKey(params.key);
  if (signing === null) return data({ error: "This link is no longer valid." }, { status: 410, headers });
  if (parsed.data.intent === "switch-account") {
    await signOutThisDevice(supabase);
    throw redirect(`/sign/${params.key}`, { headers });
  }
  const redirectTo = `${getServerEnv().PUBLIC_ORIGIN}/auth/callback?next=${encodeURIComponent(`/sign/${params.key}`)}`;
  const { error } = await supabase.auth.signInWithOtp({ email: signing.email, options: { shouldCreateUser: true, emailRedirectTo: redirectTo } });
  if (error !== null) {
    const message = error.status === 429 ? "Too many links requested. Wait a minute and try again." : "We couldn't send the link. Please try again.";
    return data({ error: message }, { status: error.status === 429 ? 429 : 502, headers });
  }
  return data({ sent: true }, { headers });
}

export default function SigningLink({ loaderData }: Route.ComponentProps) {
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
          <p className="text-ink-muted">This contract link isn&apos;t valid. Ask the office to send it again.</p>
        </div>
      )}
      {view.status === "voided" && (
        <div className="flex flex-col gap-3">
          <h1 className="text-3xl">This contract can&apos;t be signed</h1>
          <p className="text-ink-muted">It was replaced or withdrawn. Open the newest link we sent you, or contact the office.</p>
        </div>
      )}
      {view.status === "error" && (
        <div className="flex flex-col gap-3">
          <h1 className="text-3xl">Can&apos;t open this contract</h1>
          <FormMessage tone="error">{view.message}</FormMessage>
        </div>
      )}
      {view.status === "needs-sign-in" && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <h1 className="text-3xl">Your contract{companyName !== null ? ` from ${companyName}` : ""}</h1>
            <p className="text-ink-muted">
              {view.title}. To keep it private, we&apos;ll email a sign-in link to {view.maskedEmail}, the address it was sent to.
            </p>
          </div>
          {error !== undefined && <FormMessage tone="error">{error}</FormMessage>}
          {sent ? (
            <FormMessage tone="info">Check your email for the sign-in link. Open it on this device to read and sign your contract.</FormMessage>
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
            <h1 className="text-3xl">This link is for someone else</h1>
            <p className="text-ink-muted">
              You&apos;re signed in as {view.signedInAs}. Each homeowner signs from the link sent to their own email; this one went to {view.maskedEmail}.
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
