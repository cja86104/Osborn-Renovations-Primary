import { Resend } from "resend";
import { getServerEnv } from "~/lib/env.server";
import type { EmailTransport } from "./queue.server";

/** Addresses under names reserved for testing and examples (RFC 2606): nobody can have one, so every email to one bounces. */
const RESERVED = /@(?:[^@]+\.)?(?:test|example|invalid|localhost|example\.(?:com|net|org))$/i;
export const isReservedAddress = (email: string) => RESERVED.test(email.trim());

/** Kept as the provider's id for an email that wasn't handed to Resend. */
export const NOT_SENT_RESERVED = "not-sent:reserved-address";

/**
 * Sends through Resend. An email to a reserved address (test runs and review accounts make them) is finished without
 * going out: bounces hurt how the company's real email is treated (Chris, 28 Dec 2026).
 */
export function createResendTransport(apiKey: string, from: string): EmailTransport {
  const resend = new Resend(apiKey);
  return {
    async send(message) {
      if (isReservedAddress(message.to)) return { providerId: NOT_SENT_RESERVED };
      const { data, error } = await resend.emails.send(
        {
          from,
          to: message.to,
          subject: message.subject,
          html: message.html,
          text: message.text,
          ...(message.attachments === undefined
            ? {}
            : { attachments: message.attachments.map((a) => ({ filename: a.filename, content: Buffer.from(a.content).toString("base64") })) }),
        },
        { idempotencyKey: message.idempotencyKey },
      );
      if (error !== null) {
        throw new Error(`Resend ${error.name}${error.statusCode !== null ? ` (${String(error.statusCode)})` : ""}: ${error.message}`);
      }
      return { providerId: data.id };
    },
  };
}

export function resendTransportFromEnv(): EmailTransport {
  const env = getServerEnv();
  return createResendTransport(env.RESEND_API_KEY, env.EMAIL_FROM);
}
