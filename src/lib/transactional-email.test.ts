import assert from "node:assert/strict";
import test from "node:test";
import {
  sendAccountInvitationEmail,
  sendWorkspaceNotificationEmails,
  setMailSenderForTesting,
} from "./transactional-email";

type SentMail = {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
};

const ENV_KEYS = ["GMAIL_USER", "GMAIL_APP_PASSWORD", "EMAIL_FROM", "BETTER_AUTH_URL"];

function withEnvironment(run: () => Promise<void>) {
  return async () => {
    const previous = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
    process.env.GMAIL_USER = "eist.classroom@gmail.com";
    process.env.GMAIL_APP_PASSWORD = "abcd efgh ijkl mnop";
    delete process.env.EMAIL_FROM;
    process.env.BETTER_AUTH_URL = "https://classroom.example.edu";
    try {
      await run();
    } finally {
      setMailSenderForTesting(null);
      for (const key of ENV_KEYS) {
        if (previous[key] === undefined) delete process.env[key];
        else process.env[key] = previous[key];
      }
    }
  };
}

test(
  "sends escaped notification content to the configured application origin",
  withEnvironment(async () => {
    const sent: SentMail[] = [];
    setMailSenderForTesting({
      sendMail: (async (message: SentMail) => {
        sent.push(message);
        return {};
      }) as never,
    });

    await sendWorkspaceNotificationEmails([
      {
        to: "student@example.edu",
        recipientName: "A Student",
        title: "New <quiz>\nposted",
        message: "Review <this> material & submit.",
        destination: "/quizzes",
      },
    ]);

    assert.equal(sent.length, 1);
    assert.equal(sent[0].from, "EIST CLASSROOM <eist.classroom@gmail.com>");
    assert.equal(sent[0].to, "student@example.edu");
    assert.equal(sent[0].subject, "EIST CLASSROOM: New <quiz> posted");
    assert.match(sent[0].html, /New &lt;quiz&gt;/);
    assert.match(sent[0].html, /Review &lt;this&gt; material &amp; submit\./);
    assert.match(sent[0].html, /background:#006b3f;color:#fff/);
    assert.match(sent[0].html, /https:\/\/classroom\.example\.edu\/quizzes/);
    assert.match(sent[0].text, /https:\/\/classroom\.example\.edu\/quizzes/);
  }),
);

test(
  "invitation email links to the activation page on the app origin",
  withEnvironment(async () => {
    const sent: SentMail[] = [];
    setMailSenderForTesting({
      sendMail: (async (message: SentMail) => {
        sent.push(message);
        return {};
      }) as never,
    });

    await sendAccountInvitationEmail({
      to: "student@gmail.com",
      recipientName: "Ama",
      roleLabel: "student",
      token: "tok_123",
      validDays: 7,
    });

    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, "student@gmail.com");
    assert.match(
      sent[0].html,
      /https:\/\/classroom\.example\.edu\/reset-password\?invite=1&amp;token=tok_123/,
    );
    assert.match(sent[0].text, /expires in 7 days/);
  }),
);

test(
  "reports a rejected notification email batch without exposing the app password",
  withEnvironment(async () => {
    const errors: unknown[][] = [];
    const originalConsoleError = console.error;
    console.error = (...args: unknown[]) => {
      errors.push(args);
    };
    setMailSenderForTesting({
      sendMail: (async () => {
        throw Object.assign(new Error("Invalid login"), { code: "EAUTH" });
      }) as never,
    });

    try {
      await assert.rejects(
        sendWorkspaceNotificationEmails([
          {
            to: "student@example.edu",
            recipientName: "A Student",
            title: "New material",
            message: "A new resource is available.",
            destination: "/materials",
          },
        ]),
        /Email delivery failed for 1 of 1 messages/,
      );
    } finally {
      console.error = originalConsoleError;
    }
    assert.ok(!JSON.stringify(errors).includes("abcdefghijklmnop"));
  }),
);

test(
  "fails clearly when Gmail credentials are missing",
  withEnvironment(async () => {
    delete process.env.GMAIL_APP_PASSWORD;
    await assert.rejects(
      sendWorkspaceNotificationEmails([
        {
          to: "student@example.edu",
          recipientName: "A Student",
          title: "t",
          message: "m",
          destination: "/materials",
        },
      ]),
      /GMAIL_USER and GMAIL_APP_PASSWORD/,
    );
  }),
);
