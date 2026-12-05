import nodemailer, { type Transporter } from "nodemailer";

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

type MailMessage = {
  to: string;
  subject: string;
  html: string;
  text: string;
};

type MailSender = Pick<Transporter, "sendMail">;

let cachedTransporter: { key: string; transporter: Transporter } | null = null;
let testSender: MailSender | null = null;

/** Test hook: replaces the SMTP transport. Pass null to restore it. */
export function setMailSenderForTesting(sender: MailSender | null) {
  testSender = sender;
}

function getEmailConfig() {
  const user = process.env.GMAIL_USER?.trim();
  // Google displays app passwords in four groups separated by spaces.
  const appPassword = process.env.GMAIL_APP_PASSWORD?.replace(/\s+/g, "");
  if (!user || !appPassword) {
    throw new Error(
      "Email delivery is not configured. Set GMAIL_USER and GMAIL_APP_PASSWORD.",
    );
  }
  const from = process.env.EMAIL_FROM?.trim() || `EIST CLASSROOM <${user}>`;
  if (/[\r\n]/.test(from) || /[\r\n]/.test(user)) {
    throw new Error("GMAIL_USER and EMAIL_FROM must be single-line values.");
  }
  return { user, appPassword, from };
}

function getSender(config: ReturnType<typeof getEmailConfig>): MailSender {
  if (testSender) return testSender;
  const key = `${config.user}:${config.appPassword}`;
  if (!cachedTransporter || cachedTransporter.key !== key) {
    cachedTransporter = {
      key,
      transporter: nodemailer.createTransport({
        host: "smtp.gmail.com",
        port: 465,
        secure: true,
        pool: true,
        maxConnections: 3,
        maxMessages: 100,
        connectionTimeout: 15_000,
        socketTimeout: 20_000,
        auth: { user: config.user, pass: config.appPassword },
      }),
    };
  }
  return cachedTransporter.transporter;
}

const SEND_CONCURRENCY = 3;

async function deliver(messages: MailMessage[]) {
  if (!messages.length) return;
  const config = getEmailConfig();
  const sender = getSender(config);
  let failures = 0;
  let firstFailure = "";

  for (let start = 0; start < messages.length; start += SEND_CONCURRENCY) {
    const results = await Promise.allSettled(
      messages.slice(start, start + SEND_CONCURRENCY).map((message) =>
        sender.sendMail({
          from: config.from,
          to: message.to,
          subject: message.subject,
          html: message.html,
          text: message.text,
        }),
      ),
    );
    for (const result of results) {
      if (result.status === "rejected") {
        failures += 1;
        if (!firstFailure) {
          const reason: unknown = result.reason;
          firstFailure =
            reason instanceof Error
              ? `${(reason as { code?: string }).code ?? reason.name}: ${reason.message}`
              : "Unknown error";
        }
      }
    }
  }

  if (failures > 0) {
    console.error("Gmail SMTP email delivery failed:", {
      failed: failures,
      total: messages.length,
      firstError: firstFailure.slice(0, 500),
    });
    throw new Error(
      `Email delivery failed for ${failures} of ${messages.length} messages. Check server logs.`,
    );
  }
}

export async function sendTransactionalAuthEmail(email: AuthEmail) {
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
  await deliver([
    {
      to: email.to,
      subject: email.subject,
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#004b2b"><h1 style="font-size:22px;color:#006b3f;border-bottom:2px solid #d6ad2b;padding-bottom:8px">EIST CLASSROOM</h1><p>Hello ${name},</p><p>${label} using the secure button below:</p><p style="margin:28px 0"><a href="${url}" style="background:#006b3f;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">${label}</a></p><p style="font-size:14px;color:#52606d">${expiryNote}</p><p style="font-size:13px;color:#52606d">If you did not request this, you can ignore this email.</p></div>`,
      text: `EIST CLASSROOM\n\nHello ${email.recipientName || "there"},\n\n${email.actionLabel} using this secure link:\n${actionUrl.toString()}\n\n${email.expiryNote}\n\nIf you did not request this, you can ignore this email.`,
    },
  ]);
}

export async function sendWorkspaceNotificationEmails(
  emails: WorkspaceNotificationEmail[],
) {
  if (!emails.length) return;
  const configuredOrigin = new URL(
    process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
  ).origin;
  const messages = emails.map((email) => {
    const actionUrl = new URL(email.destination, configuredOrigin).toString();
    const name = escapeHtml(email.recipientName || "there");
    const title = escapeHtml(email.title);
    const message = escapeHtml(email.message);
    return {
      to: email.to,
      subject: `EIST CLASSROOM: ${email.title.replace(/[\r\n]+/g, " ")}`,
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#004b2b"><h1 style="font-size:22px;color:#006b3f;border-bottom:2px solid #d6ad2b;padding-bottom:8px">EIST CLASSROOM</h1><p>Hello ${name},</p><h2 style="font-size:18px">${title}</h2><p style="white-space:pre-wrap">${message}</p><p style="margin:28px 0"><a href="${escapeHtml(actionUrl)}" style="background:#006b3f;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">Open EIST CLASSROOM</a></p></div>`,
      text: `EIST CLASSROOM\n\nHello ${email.recipientName || "there"},\n\n${email.title}\n\n${email.message}\n\nOpen EIST CLASSROOM: ${actionUrl}`,
    };
  });
  await deliver(messages);
}

function brandedEmail(email: {
  to: string;
  recipientName: string;
  subject: string;
  heading: string;
  paragraphs: string[];
  actionLabel: string;
  actionUrl: string;
  footnote?: string;
}) {
  const name = escapeHtml(email.recipientName || "there");
  const paragraphsHtml = email.paragraphs
    .map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`)
    .join("");
  const footnote = email.footnote ? escapeHtml(email.footnote) : "";
  return {
    to: email.to,
    subject: email.subject,
    html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#004b2b"><h1 style="font-size:22px;color:#006b3f;border-bottom:2px solid #d6ad2b;padding-bottom:8px">EIST CLASSROOM</h1><p>Hello ${name},</p><h2 style="font-size:18px">${escapeHtml(email.heading)}</h2>${paragraphsHtml}<p style="margin:28px 0"><a href="${escapeHtml(email.actionUrl)}" style="background:#006b3f;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:bold">${escapeHtml(email.actionLabel)}</a></p>${footnote ? `<p style="font-size:14px;color:#52606d">${footnote}</p>` : ""}</div>`,
    text: `EIST CLASSROOM\n\nHello ${email.recipientName || "there"},\n\n${email.heading}\n\n${email.paragraphs.join("\n\n")}\n\n${email.actionLabel}: ${email.actionUrl}${email.footnote ? `\n\n${email.footnote}` : ""}`,
  };
}

async function postSingleEmail(message: ReturnType<typeof brandedEmail>) {
  await deliver([message]);
}

function trustedUrl(path: string) {
  const origin = new URL(
    process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
  ).origin;
  return new URL(path, origin).toString();
}

export function buildActivationPath(token: string) {
  return `/reset-password?invite=1&token=${encodeURIComponent(token)}`;
}

export async function sendAccountInvitationEmail(input: {
  to: string;
  recipientName: string;
  roleLabel: string;
  token: string;
  validDays: number;
}) {
  await postSingleEmail(
    brandedEmail({
      to: input.to,
      recipientName: input.recipientName,
      subject: "You're invited to EIST CLASSROOM",
      heading: "Activate your account",
      paragraphs: [
        `An administrator has created an EIST CLASSROOM ${input.roleLabel} account for you.`,
        "Select the button below to create your password and activate the account.",
      ],
      actionLabel: "Activate your account",
      actionUrl: trustedUrl(buildActivationPath(input.token)),
      footnote: `This activation link expires in ${input.validDays} days and can be used once. If you were not expecting this invitation, you can ignore this email.`,
    }),
  );
}

export async function sendWelcomeEmail(input: {
  to: string;
  recipientName: string;
}) {
  await postSingleEmail(
    brandedEmail({
      to: input.to,
      recipientName: input.recipientName,
      subject: "Welcome to EIST CLASSROOM",
      heading: "Your account is active",
      paragraphs: [
        "Your password has been created and your account is ready.",
        "You can now sign in to see your courses, assignments, quizzes and notifications. New activity will also be emailed to you.",
      ],
      actionLabel: "Sign in to EIST CLASSROOM",
      actionUrl: trustedUrl("/login"),
    }),
  );
}
