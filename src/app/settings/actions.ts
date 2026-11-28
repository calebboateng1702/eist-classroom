"use server";

import { Prisma } from "../../../generated/prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";

export type ProfileActionState = {
  error?: string;
  success?: string;
};

const profileSchema = z.object({
  firstName: z.string().trim().min(1, "Enter your first name.").max(80),
  lastName: z.string().trim().min(1, "Enter your last name.").max(80),
  phone: z
    .string()
    .trim()
    .max(30)
    .refine((value) => {
      if (!value) return true;
      if (!/^\+?[0-9()\-\s]{7,30}$/.test(value)) return false;
      const digits = value.replace(/\D/g, "").length;
      return digits >= 7 && digits <= 15;
    }, "Enter a valid phone number or leave it blank."),
});

export async function updateProfile(
  _previousState: ProfileActionState,
  formData: FormData,
): Promise<ProfileActionState> {
  const parsed = profileSchema.safeParse({
    firstName: formData.get("firstName"),
    lastName: formData.get("lastName"),
    phone: formData.get("phone"),
  });
  if (!parsed.success) {
    return {
      error: [...new Set(parsed.error.issues.map((issue) => issue.message))].join(" "),
    };
  }

  const user = await getCurrentUser();
  if (!user) {
    return { error: "Your session has expired. Sign in again." };
  }

  try {
    await prisma.$transaction(async (transaction) => {
      await transaction.user.update({
        where: { id: user.id },
        data: {
          firstName: parsed.data.firstName,
          lastName: parsed.data.lastName,
          phone: parsed.data.phone || null,
        },
      });
      await transaction.auditLog.create({
        data: {
          actorId: user.id,
          action: "PROFILE_UPDATED",
          entityType: "User",
          entityId: user.id,
          metadata: {
            changedFields: ["firstName", "lastName", "phone"],
          },
        },
      });
    });

    revalidatePath("/");
    revalidatePath("/settings");
    return { success: "Your profile has been updated." };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2025") {
        return { error: "Your account is unavailable. Sign in again." };
      }
    }
    console.error("Profile update failed:", error);
    return { error: "We could not update your profile. Please try again." };
  }
}
