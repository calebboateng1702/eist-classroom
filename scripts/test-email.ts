
import "dotenv/config";
import nodemailer from "nodemailer";

async function main() {
  const user = process.env.GMAIL_USER?.trim();
  const password = process.env.GMAIL_APP_PASSWORD?.replace(/\s+/g, "");
  const from = process.env.EMAIL_FROM?.trim() || `EIST CLASSROOM <${user}>`;

  if (!user || !password) {
    throw new Error("GMAIL_USER or GMAIL_APP_PASSWORD is missing.");
  }

  const transporter = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user, pass: password },
    connectionTimeout: 15000,
  });

  try {
    await transporter.verify();

    console.log("SMTP authentication successful.");
    console.log("Sending test email to:", user);

    const result = await transporter.sendMail({
      from,
      to: user,
      subject: "EIST CLASSROOM - Email Delivery Test",
      text: `Hello,

This is a test email from EIST CLASSROOM.

Your application's Gmail SMTP delivery is working.

Regards,
EIST CLASSROOM`,
      html: `
        <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#004b2b">
          <h2 style="color:#006b3f">EIST CLASSROOM</h2>
          <h3>Email Delivery Test</h3>
          <p>Hello,</p>
          <p>Your application's Gmail SMTP email delivery is working.</p>
          <p>Regards,<br/>EIST CLASSROOM</p>
        </div>
      `,
    });

    console.log("EMAIL ACCEPTED BY SMTP SERVER");
    console.log("Message ID:", result.messageId);
    console.log("Accepted recipients:", result.accepted);
    console.log("Rejected recipients:", result.rejected);
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    console.error("EMAIL TEST FAILED:", {
      code: err.code,
      message: err.message,
    });
    process.exitCode = 1;
  } finally {
    transporter.close();
  }
}

main();
