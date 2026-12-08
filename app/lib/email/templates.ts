export type InvitationEmailData = {
  companyName: string;
  inviterName: string;
  recipientName: string;
  roleLabel: string;
  acceptUrl: string;
  expiresAt: Date;
  timezone: string;
};

export type RenderedEmail = { subject: string; html: string; text: string };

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
