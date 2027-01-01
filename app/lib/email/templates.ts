import { formatCents } from "~/lib/money";

export type InvitationEmailData = {
  companyName: string;
  inviterName: string;
  recipientName: string;
  roleLabel: string;
  acceptUrl: string;
  expiresAt: Date;
  timezone: string;
};

export type EmailAttachment = { filename: string; content: Uint8Array };
export type RenderedEmail = { subject: string; html: string; text: string; attachments?: readonly EmailAttachment[] };

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatExpiry(date: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function renderInvitationEmail(data: InvitationEmailData): RenderedEmail {
  const role = data.roleLabel.toLowerCase();
  const expires = formatExpiry(data.expiresAt, data.timezone);
  const subject = `${data.companyName} invited you`;

  const text = [
    `Hi ${data.recipientName},`,
    "",
    `${data.inviterName} invited you to ${data.companyName} as ${role}.`,
    "",
    "Accept the invitation:",
    data.acceptUrl,
    "",
    `This link works once and expires ${expires}.`,
    "If you weren't expecting this, you can ignore this email.",
  ].join("\n");

  const e = {
    company: escapeHtml(data.companyName),
    inviter: escapeHtml(data.inviterName),
    recipient: escapeHtml(data.recipientName),
    role: escapeHtml(role),
    url: escapeHtml(data.acceptUrl),
    expires: escapeHtml(expires),
  };
  const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:0;background:#f7f2ea;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f2ea;padding:32px 16px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fffdf9;border:1px solid #e1d7c5;border-radius:10px;">
<tr><td style="padding:32px 32px 8px;font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.2;color:#16191d;">${e.company}</td></tr>
<tr><td style="padding:8px 32px 0;font-family:Helvetica,Arial,sans-serif;font-size:16px;line-height:1.55;color:#16191d;">
<p style="margin:0 0 12px;">Hi ${e.recipient},</p>
<p style="margin:0 0 24px;">${e.inviter} invited you to ${e.company} as ${e.role}.</p>
</td></tr>
<tr><td style="padding:0 32px 24px;">
<a href="${e.url}" style="display:inline-block;background:#16191d;color:#ffffff;font-family:Helvetica,Arial,sans-serif;font-size:16px;font-weight:600;text-decoration:none;padding:12px 22px;border-radius:999px;">Accept invitation</a>
</td></tr>
<tr><td style="padding:0 32px 32px;font-family:Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:#5d636b;">
<p style="margin:0 0 8px;">This link works once and expires ${e.expires}.</p>
<p style="margin:0;">If you weren't expecting this, you can ignore this email.</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  return { subject, html, text };
}

export type NotificationEmailData = {
  companyName: string;
  recipientName: string;
  title: string;
  body: string | null;
  /** Full link on this installation, built by the sender from its own origin. */
  url: string;
};

/** A notification by email: the same title and text as in the app, and a button back to it. */
export function renderNotificationEmail(data: NotificationEmailData): RenderedEmail {
  const subject = `${data.companyName}: ${data.title}`;
  const text = [
    `Hi ${data.recipientName},`,
    "",
    data.title,
    ...(data.body !== null ? ["", data.body] : []),
    "",
    "Open it:",
    data.url,
    "",
    "You can choose which updates you get by email in your account.",
  ].join("\n");

  const e = {
    company: escapeHtml(data.companyName),
    recipient: escapeHtml(data.recipientName),
    title: escapeHtml(data.title),
    body: data.body === null ? null : escapeHtml(data.body),
    url: escapeHtml(data.url),
  };
  const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:0;background:#f7f2ea;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f2ea;padding:32px 16px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fffdf9;border:1px solid #e1d7c5;border-radius:10px;">
<tr><td style="padding:32px 32px 8px;font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.2;color:#16191d;">${e.company}</td></tr>
<tr><td style="padding:8px 32px 0;font-family:Helvetica,Arial,sans-serif;font-size:16px;line-height:1.55;color:#16191d;">
<p style="margin:0 0 12px;">Hi ${e.recipient},</p>
<p style="margin:0 0 ${e.body === null ? "24" : "8"}px;font-weight:600;">${e.title}</p>
${e.body === null ? "" : `<p style="margin:0 0 24px;">${e.body}</p>`}
</td></tr>
<tr><td style="padding:0 32px 24px;">
<a href="${e.url}" style="display:inline-block;background:#16191d;color:#ffffff;font-family:Helvetica,Arial,sans-serif;font-size:16px;font-weight:600;text-decoration:none;padding:12px 22px;border-radius:999px;">Open</a>
</td></tr>
<tr><td style="padding:0 32px 32px;font-family:Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:#5d636b;">
<p style="margin:0;">You can choose which updates you get by email in your account.</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  return { subject, html, text };
}

/** Homeowner messages from Leads (Phase 2 spec §6). No links: the homeowner has no account yet. */
export type VisitEmailData = {
  companyName: string;
  companyPhone: string | null;
  customerName: string;
  /** ISO instant of the visit. */
  startsAt: string;
  timezone: string;
  addressLine: string;
};

export type ProposalNudgeEmailData = {
  companyName: string;
  companyPhone: string | null;
  customerName: string;
  jobLine: string;
};

function formatVisitTime(iso: string, timezone: string): { day: string; time: string } {
  const date = new Date(iso);
  return {
    day: new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "long", month: "long", day: "numeric" }).format(date),
    time: new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "numeric", minute: "2-digit" }).format(date),
  };
}

function contactLine(phone: string | null): string {
  return phone === null ? "Just reply to this email if anything changes." : `Just reply to this email or call ${phone} if anything changes.`;
}

/** A short plain message from the company: greeting, paragraphs, sign-off. Every value is escaped in the HTML. */
function plainMessage(subject: string, companyName: string, customerName: string, paragraphs: readonly string[]): RenderedEmail {
  const text = [`Hi ${customerName},`, "", ...paragraphs.flatMap((p) => [p, ""]), companyName].join("\n");
  const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:0;background:#f7f2ea;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f2ea;padding:32px 16px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fffdf9;border:1px solid #e1d7c5;border-radius:10px;">
<tr><td style="padding:32px 32px 8px;font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.2;color:#16191d;">${escapeHtml(companyName)}</td></tr>
<tr><td style="padding:8px 32px 32px;font-family:Helvetica,Arial,sans-serif;font-size:16px;line-height:1.55;color:#16191d;">
<p style="margin:0 0 12px;">Hi ${escapeHtml(customerName)},</p>
${paragraphs.map((p) => `<p style="margin:0 0 12px;">${escapeHtml(p)}</p>`).join("\n")}
<p style="margin:12px 0 0;">${escapeHtml(companyName)}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
  return { subject, html, text };
}

export function renderVisitConfirmationEmail(data: VisitEmailData): RenderedEmail {
  const { day, time } = formatVisitTime(data.startsAt, data.timezone);
  return plainMessage(`${data.companyName}: your site visit is booked`, data.companyName, data.customerName, [
    `Thanks for calling. We'll come out to ${data.addressLine} on ${day} at ${time} to look at the job.`,
    contactLine(data.companyPhone),
  ]);
}

export function renderVisitReminderEmail(data: VisitEmailData): RenderedEmail {
  const { time } = formatVisitTime(data.startsAt, data.timezone);
  return plainMessage(`${data.companyName}: see you tomorrow`, data.companyName, data.customerName, [
    `A reminder that we'll be at ${data.addressLine} tomorrow at ${time} for the site visit.`,
    contactLine(data.companyPhone),
  ]);
}

export function renderProposalNudgeEmail(data: ProposalNudgeEmailData): RenderedEmail {
  return plainMessage(`${data.companyName}: following up on your proposal`, data.companyName, data.customerName, [
    `We wanted to check in on the proposal we sent you for this job: ${data.jobLine}. Happy to answer any questions or adjust anything.`,
    data.companyPhone === null ? "Just reply to this email." : `Just reply to this email or call ${data.companyPhone}.`,
  ]);
}

/** The proposal email (Phase 3B): a link to the proposal, built by renderQueuedEmail from the sending server's origin. */
export type ProposalEmailData = {
  companyName: string;
  customerName: string;
  title: string;
  /** The company date the proposal expires, YYYY-MM-DD. */
  expiresOn: string;
  url: string;
};

function formatCompanyDate(day: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" }).format(new Date(`${day}T12:00:00Z`));
}

export function renderProposalEmail(data: ProposalEmailData): RenderedEmail {
  const subject = `${data.companyName}: your proposal for ${data.title}`;
  const expires = formatCompanyDate(data.expiresOn);
  const text = [
    `Hi ${data.customerName},`,
    "",
    `Your proposal for ${data.title} is ready. Open it to see your options, pick the ones you want and accept, or ask us a question.`,
    "",
    data.url,
    "",
    `It's good until ${expires}. To keep it private, we'll email you a sign-in link when you open it.`,
    "",
    data.companyName,
  ].join("\n");
  const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:0;background:#f7f2ea;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f2ea;padding:32px 16px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fffdf9;border:1px solid #e1d7c5;border-radius:10px;">
<tr><td style="padding:32px 32px 8px;font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.2;color:#16191d;">${escapeHtml(data.companyName)}</td></tr>
<tr><td style="padding:8px 32px 32px;font-family:Helvetica,Arial,sans-serif;font-size:16px;line-height:1.55;color:#16191d;">
<p style="margin:0 0 12px;">Hi ${escapeHtml(data.customerName)},</p>
<p style="margin:0 0 20px;">Your proposal for ${escapeHtml(data.title)} is ready. Open it to see your options, pick the ones you want and accept, or ask us a question.</p>
<a href="${escapeHtml(data.url)}" style="display:inline-block;background:#16191d;color:#ffffff;font-family:Helvetica,Arial,sans-serif;font-size:16px;font-weight:600;text-decoration:none;padding:12px 22px;border-radius:999px;">View your proposal</a>
<p style="margin:20px 0 0;">It's good until ${escapeHtml(expires)}. To keep it private, we'll email you a sign-in link when you open it.</p>
<p style="margin:12px 0 0;">${escapeHtml(data.companyName)}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
  return { subject, html, text };
}

/** A message from the company with one button: greeting, a paragraph, the button, a closing note. Everything is escaped in the HTML. */
function buttonMessage(m: {
  subject: string;
  companyName: string;
  recipientName: string;
  paragraph: string;
  button: string;
  url: string;
  note: string;
}): RenderedEmail {
  const text = [`Hi ${m.recipientName},`, "", m.paragraph, "", m.url, "", m.note, "", m.companyName].join("\n");
  const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:0;background:#f7f2ea;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f2ea;padding:32px 16px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fffdf9;border:1px solid #e1d7c5;border-radius:10px;">
<tr><td style="padding:32px 32px 8px;font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.2;color:#16191d;">${escapeHtml(m.companyName)}</td></tr>
<tr><td style="padding:8px 32px 32px;font-family:Helvetica,Arial,sans-serif;font-size:16px;line-height:1.55;color:#16191d;">
<p style="margin:0 0 12px;">Hi ${escapeHtml(m.recipientName)},</p>
<p style="margin:0 0 20px;">${escapeHtml(m.paragraph)}</p>
<a href="${escapeHtml(m.url)}" style="display:inline-block;background:#16191d;color:#ffffff;font-family:Helvetica,Arial,sans-serif;font-size:16px;font-weight:600;text-decoration:none;padding:12px 22px;border-radius:999px;">${escapeHtml(m.button)}</a>
<p style="margin:20px 0 0;">${escapeHtml(m.note)}</p>
<p style="margin:12px 0 0;">${escapeHtml(m.companyName)}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
  return { subject: m.subject, html, text };
}

/** The signing email (Phase 4): one homeowner signer's own link, built from the sending server's origin. */
export type ContractSigningEmailData = { companyName: string; signerName: string; title: string; key: string };

export function renderContractSigningEmail(data: ContractSigningEmailData, publicOrigin: string): RenderedEmail {
  return buttonMessage({
    subject: `${data.companyName}: your contract for ${data.title} is ready to sign`,
    companyName: data.companyName,
    recipientName: data.signerName,
    paragraph: `Your contract for ${data.title} is ready. Open it to read it through and sign.`,
    button: "Review and sign",
    url: `${new URL(publicOrigin).origin}/sign/${data.key}`,
    note: "This link is only for you. To keep it private, we'll email you a sign-in link when you open it.",
  });
}

/** The executed contract (Phase 4): the signed PDF attached, and a link to it in the portal. */
export type ContractExecutedEmailData = { companyName: string; signerName: string; title: string; contractId: string };

export function renderContractExecutedEmail(data: ContractExecutedEmailData, publicOrigin: string, attachment: EmailAttachment): RenderedEmail {
  return {
    ...buttonMessage({
      subject: `${data.companyName}: your signed contract for ${data.title}`,
      companyName: data.companyName,
      recipientName: data.signerName,
      paragraph: `Everyone has signed the contract for ${data.title}. Your signed copy is attached.`,
      button: "Open your contract",
      url: `${new URL(publicOrigin).origin}/portal/contracts/${data.contractId}`,
      note: "It also stays in your portal, so you can download it again at any time.",
    }),
    attachments: [attachment],
  };
}

/** The invoice email (Phase 5A): what is due, and a link to it in the portal. */
export type InvoiceEmailData = {
  companyName: string;
  signerName: string;
  jobName: string;
  number: number;
  name: string;
  amountCents: number;
  /** The company date it is due, YYYY-MM-DD. */
  dueOn: string;
  invoiceId: string;
};

export function renderInvoiceEmail(data: InvoiceEmailData, publicOrigin: string): RenderedEmail {
  const invoice = `invoice ${String(data.number)}`;
  const amount = formatCents(data.amountCents);
  return buttonMessage({
    subject: `${data.companyName}: ${invoice} for ${amount}`,
    companyName: data.companyName,
    recipientName: data.signerName,
    paragraph: `Invoice ${String(data.number)} for ${data.name} on ${data.jobName} is ready. ${amount} is due ${formatCompanyDate(data.dueOn)}.`,
    button: "View your invoice",
    url: `${new URL(publicOrigin).origin}/portal/invoices/${data.invoiceId}`,
    note: "Open it to see what it is for and how to pay. It stays in your portal with your other payments.",
  });
}

/** A receipt, or a payment that didn't go through (Phase 5A): one of the invoice's payments, linked to the invoice. */
export type PaymentEmailData = {
  companyName: string;
  signerName: string;
  jobName: string;
  number: number;
  name: string;
  method: "bank" | "card" | "check" | "cash" | "other";
  amountCents: number;
  /** What is still to pay on the invoice after it. */
  balanceCents: number;
  invoiceId: string;
  /** A quick job's link key (0053), read when the email is sent; null for a contract's invoice. */
  payKey: string | null;
};

/** What a payment was for and where to see it: a contract's invoice in the portal, or a quick job's own page. */
function paymentOf(data: Omit<PaymentEmailData, "balanceCents">, publicOrigin: string) {
  const { origin } = new URL(publicOrigin);
  return data.payKey === null
    ? { what: `invoice ${String(data.number)}, ${data.name}, on ${data.jobName}`, button: "View your invoice", url: `${origin}/portal/invoices/${data.invoiceId}` }
    : { what: data.name, button: "View your receipt", url: `${origin}/pay/${data.payKey}` };
}

const PAID_HOW = { bank: " by bank transfer", card: " by card", check: " by check", cash: " in cash", other: "" } as const;

/** `receivedOn` is a company date, YYYY-MM-DD. */
export function renderPaymentReceivedEmail(data: PaymentEmailData & { receivedOn: string }, publicOrigin: string): RenderedEmail {
  const amount = formatCents(data.amountCents);
  const { what, button, url } = paymentOf(data, publicOrigin);
  const quick = data.payKey !== null;
  const left = data.balanceCents === 0 ? (quick ? "It is paid in full." : "The invoice is paid.") : `${formatCents(data.balanceCents)} is still to pay${quick ? "" : " on it"}.`;
  return buttonMessage({
    subject: `${data.companyName}: payment received, ${amount}`,
    companyName: data.companyName,
    recipientName: data.signerName,
    paragraph: `We received ${amount}${PAID_HOW[data.method]} on ${formatCompanyDate(data.receivedOn)} for ${what}. ${left}`,
    button,
    url,
    note: quick ? "Keep this email as your receipt." : "Keep this email as your receipt. The payment also shows in your portal.",
  });
}

export function renderPaymentFailedEmail(data: PaymentEmailData, publicOrigin: string): RenderedEmail {
  const what = data.method === "bank" ? "bank transfer" : "payment";
  return buttonMessage({
    subject: `${data.companyName}: your payment didn't go through`,
    companyName: data.companyName,
    recipientName: data.signerName,
    paragraph: `The ${what} of ${formatCents(data.amountCents)} for invoice ${String(data.number)}, ${data.name}, on ${data.jobName} didn't go through, so nothing was taken. The amount is still due.`,
    button: "View your invoice",
    url: `${new URL(publicOrigin).origin}/portal/invoices/${data.invoiceId}`,
    note: "Check the account you used, or pay another way.",
  });
}

export type RefundEmailData = Omit<PaymentEmailData, "balanceCents">;

const REFUNDED_HOW = {
  bank: " to the bank account it came from. Your bank can take a few more days to show it.",
  card: " to the card it came from. Your bank can take 5 to 10 business days to show it.",
  check: ".",
  cash: ".",
  other: ".",
} as const;

/** A refund that has gone out (Phase 5A Task 7). */
export function renderRefundEmail(data: RefundEmailData, publicOrigin: string): RenderedEmail {
  const amount = formatCents(data.amountCents);
  const { what, button, url } = paymentOf(data, publicOrigin);
  return buttonMessage({
    subject: `${data.companyName}: refund of ${amount}`,
    companyName: data.companyName,
    recipientName: data.signerName,
    paragraph: `We refunded ${amount} of your payment for ${what}${REFUNDED_HOW[data.method]}`,
    button,
    url,
    note: "It doesn't make this amount due again. Call the office if you didn't expect it.",
  });
}

/** Who wrote, how many and which job; `author` and `jobName` are null for a private channel, which the email never mentions. */
export type MessageAlertEmailData = {
  companyName: string;
  recipientName: string;
  author: string | null;
  jobName: string | null;
  count: number;
  since: Date;
  timezone: string;
  url: string;
};

/** A message nobody has read for 10 minutes (Phase 6A Task 3). Never the message's words. */
export function renderMessageAlertEmail(data: MessageAlertEmailData): RenderedEmail {
  const one = data.count === 1;
  const how = one ? "a message" : `${String(data.count)} messages`;
  const news = data.author !== null ? `${data.author} sent you ${how}` : `you have ${one ? "a new message" : `${String(data.count)} new messages`}`;
  const time = new Intl.DateTimeFormat("en-US", { timeZone: data.timezone, hour: "numeric", minute: "2-digit" }).format(data.since);
  return buttonMessage({
    subject: `${data.companyName}: ${news}`,
    companyName: data.companyName,
    recipientName: data.recipientName,
    paragraph: `${news.charAt(0).toUpperCase()}${news.slice(1)}${data.jobName === null ? "" : ` about ${data.jobName}`}. ${one ? "It has" : "They have"} been waiting since ${time}.`,
    button: data.author === null ? "Open Messages" : "Read and reply",
    url: data.url,
    note: "You can choose which updates you get by email in your account.",
  });
}
