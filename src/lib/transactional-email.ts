const RESEND_EMAILS_URL = "https://api.resend.com/emails";

type AuthEmail = {
  to: string;
  recipientName: string;
  subject: string;
  actionLabel: string;
  actionUrl: string;
  expiryNote: string;
};

export type WorkspaceNotificationEmail = {
  to: string;
  recipientName: string;
  title: string;
  message: string;
  destination:
    | "/assignments"
    | "/materials"
    | "/quizzes"
    | "/presentations"
    | "/feedback"
    | "/notifications";
};

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function getEmailConfig() {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  if (!apiKey || !from) {
    throw new Error(
      "Email delivery is not configured. Set RESEND_API_KEY and EMAIL_FROM.",
    );
  }
  if (/[\r\n]/.test(from)) {
    throw new Error("EMAIL_FROM must be a single valid sender line.");
  }
  return { apiKey, from };
}

export async function sendTransactionalAuthEmail(email: AuthEmail) {
  const { apiKey, from } = getEmailConfig();
  const actionUrl = new URL(email.actionUrl);
  const configuredOrigin = new URL(
    process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
  ).origin;
  if (actionUrl.origin !== configuredOrigin) {
    throw new Error("Refusing to send an authentication link to an untrusted origin.");
  }

  const name = escapeHtml(email.recipientName || "there");
  const label = escapeHtml(email.actionLabel);
  const url = escapeHtml(actionUrl.toString());
  const expiryNote = escapeHtml(email.expiryNote);
  const response = await fetch(RESEND_EMAILS_URL, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [email.to],
      subject: email.subject,
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#004b2b"><h1 style="font-size:22px;color:#006b3f;border-bottom:2px solid #d6ad2b;padding-bottom:8px">EIST CLASSROOM</h1><p>Hello ${name},</p><p>${label} using the secure button below:</p><p style="margin:28px 0"><a href="${url}" style="background:#006b3f;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">${label}</a></p><p style="font-size:14px;color:#52606d">${expiryNote}</p><p style="font-size:13px;color:#52606d">If you did not request this, you can ignore this email.</p></div>`,
      text: `EIST CLASSROOM\n\nHello ${email.recipientName || "there"},\n\n${email.actionLabel} using this secure link:\n${actionUrl.toString()}\n\n${email.expiryNote}\n\nIf you did not request this, you can ignore this email.`,
    }),
    cache: "no-store",
  });

  await assertEmailAccepted(response);
}

export async function sendWorkspaceNotificationEmails(
  emails: WorkspaceNotificationEmail[],
) {
  if (!emails.length) return;
  const { apiKey, from } = getEmailConfig();
  const configuredOrigin = new URL(
    process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
  ).origin;
  const messages = emails.map((email) => {
    const actionUrl = new URL(email.destination, configuredOrigin).toString();
    const name = escapeHtml(email.recipientName || "there");
    const title = escapeHtml(email.title);
    const message = escapeHtml(email.message);
    return {
      from,
      to: [email.to],
      subject: `EIST CLASSROOM: ${email.title.replace(/[\r\n]+/g, " ")}`,
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#004b2b"><h1 style="font-size:22px;color:#006b3f;border-bottom:2px solid #d6ad2b;padding-bottom:8px">EIST CLASSROOM</h1><p>Hello ${name},</p><h2 style="font-size:18px">${title}</h2><p style="white-space:pre-wrap">${message}</p><p style="margin:28px 0"><a href="${escapeHtml(actionUrl)}" style="background:#006b3f;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">Open EIST CLASSROOM</a></p></div>`,
      text: `EIST CLASSROOM\n\nHello ${email.recipientName || "there"},\n\n${email.title}\n\n${email.message}\n\nOpen EIST CLASSROOM: ${actionUrl}`,
    };
  });
  const response = await fetch(`${RESEND_EMAILS_URL}/batch`, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(messages),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });

  await assertEmailAccepted(response);
}

async function assertEmailAccepted(response: Response) {
  if (!response.ok) {
    const responseBody = await response.text();

    console.error("Resend email delivery failed:", {
      status: response.status,
      details: responseBody.slice(0, 2000),
    });

    throw new Error(
      `Email delivery failed with status ${response.status}. Check server logs.`,
    );
  }
}
