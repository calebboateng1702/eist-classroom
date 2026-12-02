import assert from "node:assert/strict";
import test from "node:test";
import { sendWorkspaceNotificationEmails } from "./transactional-email";

test("sends escaped notification content to the configured application origin", async () => {
  const previous = {
    apiKey: process.env.RESEND_API_KEY,
    emailFrom: process.env.EMAIL_FROM,
    authUrl: process.env.BETTER_AUTH_URL,
  };
  const originalFetch = globalThis.fetch;
  let requestUrl = "";
  let requestInit: RequestInit | undefined;

  process.env.RESEND_API_KEY = "test-api-key";
  process.env.EMAIL_FROM = "EIST Classroom <notices@example.edu>";
  process.env.BETTER_AUTH_URL = "https://classroom.example.edu";
  globalThis.fetch = async (input, init) => {
    requestUrl = String(input);
    requestInit = init;
    return new Response(null, { status: 200 });
  };

  try {
    await sendWorkspaceNotificationEmails([
      {
        to: "student@example.edu",
        recipientName: "A Student",
        title: "New <quiz>\nposted",
        message: "Review <this> material & submit.",
        destination: "/quizzes",
      },
    ]);

    assert.equal(requestUrl, "https://api.resend.com/emails/batch");
    const body = JSON.parse(String(requestInit?.body)) as Array<{
      to: string[];
      subject: string;
      html: string;
      text: string;
    }>;
    assert.equal(body.length, 1);
    assert.deepEqual(body[0].to, ["student@example.edu"]);
    assert.equal(body[0].subject, "EIST CLASSROOM: New <quiz> posted");
    assert.match(body[0].html, /New &lt;quiz&gt;/);
    assert.match(body[0].html, /Review &lt;this&gt; material &amp; submit\./);
    assert.match(body[0].html, /background:#006b3f;color:#fff/);
    assert.match(body[0].html, /border-bottom:2px solid #d6ad2b/);
    assert.match(body[0].html, /https:\/\/classroom\.example\.edu\/quizzes/);
    assert.match(body[0].text, /https:\/\/classroom\.example\.edu\/quizzes/);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnvironment("RESEND_API_KEY", previous.apiKey);
    restoreEnvironment("EMAIL_FROM", previous.emailFrom);
    restoreEnvironment("BETTER_AUTH_URL", previous.authUrl);
  }
});

test("reports a rejected notification email batch", async () => {
  const previous = {
    apiKey: process.env.RESEND_API_KEY,
    emailFrom: process.env.EMAIL_FROM,
    authUrl: process.env.BETTER_AUTH_URL,
  };
  const originalFetch = globalThis.fetch;
  const originalConsoleError = console.error;
  process.env.RESEND_API_KEY = "test-api-key";
  process.env.EMAIL_FROM = "EIST Classroom <notices@example.edu>";
  process.env.BETTER_AUTH_URL = "https://classroom.example.edu";
  globalThis.fetch = async () => new Response(null, { status: 422 });
  console.error = () => undefined;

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
      /Email delivery failed/,
    );
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalConsoleError;
    restoreEnvironment("RESEND_API_KEY", previous.apiKey);
    restoreEnvironment("EMAIL_FROM", previous.emailFrom);
    restoreEnvironment("BETTER_AUTH_URL", previous.authUrl);
  }
});

function restoreEnvironment(name: string, value: string | undefined) {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}
