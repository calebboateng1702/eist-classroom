"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, rateLimitMessage } from "@/lib/rate-limit";
import { getRequestAuditContext } from "@/lib/request-audit-context";

export type PasswordActionState = {
  error?: string;
};

const passwordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(12).max(128),
  confirmPassword: z.string().min(12).max(128),
}).refine((value) => value.newPassword === value.confirmPassword, {
  message: "The new passwords do not match.",
  path: ["confirmPassword"],
}).refine((value) => value.currentPassword !== value.newPassword, {
  message: "Choose a new password different from your temporary password.",
  path: ["newPassword"],
});

export async function changePassword(
  _previousState: PasswordActionState,
  formData: FormData,
): Promise<PasswordActionState> {
  const parsed = passwordSchema.safeParse({
    currentPassword: formData.get("currentPassword"),
    newPassword: formData.get("newPassword"),
    confirmPassword: formData.get("confirmPassword"),
  });
  if (!parsed.success) {
    return { error: [...new Set(parsed.error.issues.map((issue) => issue.message))].join(" ") };
  }

  const user = await getCurrentUser({ allowPasswordChange: true });
  if (!user) {
    redirect("/login");
  }

  const limit = await checkRateLimit("password-change", user.id, {
    limit: 5,
    windowSeconds: 15 * 60,
  });
  if (!limit.allowed) {
    return { error: rateLimitMessage(limit.retryAfterSeconds) };
  }

  try {
    await auth.api.changePassword({
      headers: await headers(),
      body: {
        currentPassword: parsed.data.currentPassword,
        newPassword: parsed.data.newPassword,
        revokeOtherSessions: true,
      },
    });
  } catch (error) {
    console.error(
      "Password change failed:",
      error instanceof Error ? error.message : "Unknown authentication error",
    );
    return { error: "The current password could not be verified or the password change failed." };
  }

  const requestContext = await getRequestAuditContext();
  await prisma.$transaction(async (transaction) => {
    await transaction.user.update({
      where: { id: user.id },
      data: { mustChangePassword: false },
    });
    await transaction.auditLog.create({
      data: {
        actorId: user.id,
        action: "PASSWORD_CHANGED",
        entityType: "User",
        entityId: user.id,
        ipAddress: requestContext.ipAddress,
        metadata: { userAgent: requestContext.userAgent },
      },
    });
  });

  redirect("/");
}
