import { Resend } from "resend";
import { getServerEnv } from "~/lib/env.server";
import type { EmailTransport } from "./queue.server";

export function createResendTransport(apiKey: string, from: string): EmailTransport {
  const resend = new Resend(apiKey);
  return {
    async send(message) {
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
