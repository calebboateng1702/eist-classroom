import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";

export const INVITATION_VALID_DAYS = 7;
const RESET_IDENTIFIER_PREFIX = "reset-password:";

/**
 * Creates a Better Auth compatible reset-password token with a longer
 * lifetime, so the standard /reset-password flow can activate a new account.
 */
export async function createActivationToken(userId: string) {
  const token = randomBytes(24).toString("base64url");
  const expiresAt = new Date(
    Date.now() + INVITATION_VALID_DAYS * 24 * 60 * 60 * 1000,
  );

  // Only one outstanding activation link per user.
  await prisma.verification.deleteMany({
    where: { value: userId, identifier: { startsWith: RESET_IDENTIFIER_PREFIX } },
  });
  await prisma.verification.create({
    data: {
      identifier: `${RESET_IDENTIFIER_PREFIX}${token}`,
      value: userId,
      expiresAt,
    },
  });

  return token;
}
