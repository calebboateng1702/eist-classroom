import { prismaAdapter } from "@better-auth/prisma-adapter";
import { betterAuth } from "better-auth";
import { prisma } from "@/lib/prisma";
import { z } from "zod";

const secret = process.env.BETTER_AUTH_SECRET;

if (!secret || Buffer.byteLength(secret) < 32) {
  throw new Error("BETTER_AUTH_SECRET must contain at least 32 bytes.");
}

const isProduction = process.env.NODE_ENV === "production";
const baseURL = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";
const parsedBaseURL = z.string().url().safeParse(baseURL);

if (!parsedBaseURL.success) {
  throw new Error("BETTER_AUTH_URL must be an absolute URL.");
}

const authURL = new URL(parsedBaseURL.data);

if (authURL.protocol !== "http:" && authURL.protocol !== "https:") {
  throw new Error("BETTER_AUTH_URL must use HTTP or HTTPS.");
}

if (isProduction && (!process.env.BETTER_AUTH_URL || authURL.protocol !== "https:")) {
  throw new Error("Production requires BETTER_AUTH_URL to use HTTPS.");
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
    sendResetPassword: async () => {
      throw new Error("Password reset email delivery is not configured.");
    },
  },
  emailVerification: {
    sendVerificationEmail: async () => {
      throw new Error("Email verification delivery is not configured.");
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
    cookieCache: {
      enabled: false,
    },
  },
  rateLimit: {
    enabled: true,
    // "memory" is per-instance, so it does not hold on serverless hosting.
    storage: "database",
    window: 60,
    max: 100,
    customRules: {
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
    useSecureCookies: isProduction,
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
        },
      },
    },
  },
});
