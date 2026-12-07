import { prismaAdapter } from "@better-auth/prisma-adapter";
import { betterAuth } from "better-auth";
import { prisma } from "@/lib/prisma";
import {
  sendTransactionalAuthEmail,
  sendWelcomeEmail,
} from "@/lib/transactional-email";
import { z } from "zod";

const secret = process.env.BETTER_AUTH_SECRET;

if (!secret || Buffer.byteLength(secret) < 32) {
  throw new Error("BETTER_AUTH_SECRET must contain at least 32 bytes.");
}

const isVercelDeployment = process.env.VERCEL === "1";
const baseURL = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";
const parsedBaseURL = z.string().url().safeParse(baseURL);

if (!parsedBaseURL.success) {
  throw new Error("BETTER_AUTH_URL must be an absolute URL.");
}

const authURL = new URL(parsedBaseURL.data);

if (authURL.protocol !== "http:" && authURL.protocol !== "https:") {
  throw new Error("BETTER_AUTH_URL must use HTTP or HTTPS.");
}

if (
  isVercelDeployment &&
  (!process.env.BETTER_AUTH_URL || authURL.protocol !== "https:")
) {
  throw new Error("Vercel deployments require BETTER_AUTH_URL to use HTTPS.");
}

export const auth = betterAuth({
  appName: "EIST CLASSROOM",
  baseURL: authURL.origin,
  secret,
  trustedOrigins: [authURL.origin],
  database: prismaAdapter(prisma, {
    provider: "postgresql",
    transaction: true,
  }),
  user: {
    fields: {
      name: "firstName",
    },
    additionalFields: {
      lastName: {
        type: "string",
        required: true,
        input: false,
      },
    },
  },
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    requireEmailVerification: true,
    minPasswordLength: 12,
    maxPasswordLength: 128,
    revokeSessionsOnPasswordReset: true,
    resetPasswordTokenExpiresIn: 60 * 60,
    onPasswordReset: async ({ user }) => {
      const record = await prisma.user.findUnique({
        where: { id: user.id },
        select: { mustChangePassword: true, email: true, firstName: true },
      });

      // A user who still holds a temporary/invited password has just
      // activated their account: clear the flag and send a welcome email.
      if (!record?.mustChangePassword) return;

      await prisma.user.update({
        where: { id: user.id },
        data: { mustChangePassword: false },
      });

      try {
        await sendWelcomeEmail({
          to: record.email,
          recipientName: record.firstName,
        });
      } catch (error) {
        console.error("Welcome email failed:", error);
      }
    },
    sendResetPassword: async ({ user, url }) => {
      await sendTransactionalAuthEmail({
        to: user.email,
        recipientName: user.name,
        subject: "Reset your EIST CLASSROOM password",
        actionLabel: "Reset your password",
        actionUrl: url,
        expiryNote: "This password-reset link expires after one hour.",
      });
    },
  },
  emailVerification: {
    expiresIn: 60 * 60,
    sendVerificationEmail: async ({ user, url }) => {
      await sendTransactionalAuthEmail({
        to: user.email,
        recipientName: user.name,
        subject: "Verify your EIST CLASSROOM email",
        actionLabel: "Verify your email address",
        actionUrl: url,
        expiryNote: "This verification link expires after one hour.",
      });
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
    // Saves two database queries per request. Safe because getCurrentUser,
    // the session status route and the quiz endpoints still verify the session
    // row in the database, so a session revoked by signing in elsewhere is
    // rejected immediately.
    cookieCache: {
      enabled: true,
      maxAge: 60,
    },
  },
  rateLimit: {
    enabled: true,
    // "memory" is per-instance, so it does not hold on serverless hosting.
    storage: "database",
    window: 60,
    max: 100,
    customRules: {
      // Read-only and polled by every open tab; limiting it by IP throttles a
      // whole campus network that shares one address.
      "/get-session": false,
      "/sign-in/email": {
        window: 60,
        max: 5,
      },
    },
  },
  advanced: {
    database: {
      generateId: "uuid",
    },
    useSecureCookies: isVercelDeployment,
  },
  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          const user = await prisma.user.findUnique({
            where: { id: session.userId },
            select: { status: true },
          });

          if (!user || user.status !== "ACTIVE") {
            return false;
          }

          await prisma.session.deleteMany({
            where: {
              userId: session.userId,
            },
          });
        },
      },
    },
  },
});
