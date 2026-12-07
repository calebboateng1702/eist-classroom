"use server";

import { randomBytes, randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { Prisma } from "../../../../generated/prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/authorization";
import {
  INVITATION_VALID_DAYS,
  createActivationToken,
} from "@/lib/account-invitation";
import { prisma } from "@/lib/prisma";
import { sendAccountInvitationEmail } from "@/lib/transactional-email";

export type UserActionState = {
  error?: string;
  success?: string;
  temporaryPassword?: string;
};

export type UserStatusActionState = {
  error?: string;
};

const userSchema = z
  .object({
    email: z.string().trim().email("Enter a valid email address.").max(254)
      .transform((value) => value.toLowerCase()),
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(80),
    role: z.enum(["STUDENT", "LECTURER", "TEACHING_ASSISTANT"]),
    studentNumber: z.string().trim().max(40),
    programmeId: z.string(),
    staffNumber: z.string().trim().max(40),
    department: z.string().trim().max(120),
    designation: z.string().trim().max(120),
  })
  .superRefine((value, context) => {
    if (value.role === "STUDENT") {
      if (!value.studentNumber) {
        context.addIssue({
          code: "custom",
          message: "Student number is required.",
          path: ["studentNumber"],
        });
      }
      if (!z.string().uuid().safeParse(value.programmeId).success) {
        context.addIssue({
          code: "custom",
          message: "Choose an active programme.",
          path: ["programmeId"],
        });
      }
    }
  });

function readString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function validationMessage(error: z.ZodError) {
  return [...new Set(error.issues.map((issue) => issue.message))].join(" ");
}

export async function provisionUser(
  _previousState: UserActionState,
  formData: FormData,
): Promise<UserActionState> {
  const parsed = userSchema.safeParse({
    email: readString(formData, "email"),
    firstName: readString(formData, "firstName"),
    lastName: readString(formData, "lastName"),
    role: readString(formData, "role"),
    studentNumber: readString(formData, "studentNumber"),
    programmeId: readString(formData, "programmeId"),
    staffNumber: readString(formData, "staffNumber"),
    department: readString(formData, "department"),
    designation: readString(formData, "designation"),
  });
  if (!parsed.success) {
    return { error: validationMessage(parsed.error) };
  }

  try {
    const actor = await requirePermission("users.manage");
    const temporaryPassword = randomBytes(24).toString("base64url");
    const password = await hashPassword(temporaryPassword);
    const newUserId = randomUUID();

    await prisma.$transaction(async (transaction) => {
      const role = await transaction.role.findUnique({
        where: { name: parsed.data.role },
        select: {
          id: true,
          permissions: {
            select: { permission: { select: { name: true } } },
          },
        },
      });
      if (!role || role.permissions.length === 0) {
        throw new Error("Role permissions are not configured. Run npm run db:seed first.");
      }

      const profile = parsed.data.role === "STUDENT"
        ? await transaction.programme.findFirst({
            where: { id: parsed.data.programmeId, isActive: true },
            select: { id: true },
          })
        : null;
      if (parsed.data.role === "STUDENT" && !profile) {
        throw new UserActionError("Choose an active programme.");
      }

      await transaction.user.create({
        data: {
          id: newUserId,
          email: parsed.data.email,
          firstName: parsed.data.firstName,
          lastName: parsed.data.lastName,
          emailVerified: true,
          status: "ACTIVE",
          mustChangePassword: true,
          userRoles: { create: { roleId: role.id } },
          accounts: {
            create: {
              id: randomUUID(),
              accountId: newUserId,
              providerId: "credential",
              password,
            },
          },
          ...(parsed.data.role === "STUDENT" && profile
            ? {
                studentProfile: {
                  create: {
                    studentNumber: parsed.data.studentNumber,
                    programmeId: profile.id,
                  },
                },
              }
            : {
                staffProfile: {
                  create: {
                    staffNumber: parsed.data.staffNumber || null,
                    department: parsed.data.department || null,
                    designation: parsed.data.designation || null,
                  },
                },
              }),
        },
        select: { id: true },
      });

      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "USER_PROVISIONED",
          entityType: "User",
          entityId: newUserId,
          metadata: {
            role: parsed.data.role,
            email: parsed.data.email,
          },
        },
      });
    });

    revalidatePath("/admin/users");
    revalidatePath("/admin/academics");

    // Invite the user by email. The temporary password is only shown to the
    // administrator as a fallback when the invitation cannot be delivered.
    try {
      const token = await createActivationToken(newUserId);
      await sendAccountInvitationEmail({
        to: parsed.data.email,
        recipientName: parsed.data.firstName,
        roleLabel: parsed.data.role.replaceAll("_", " ").toLowerCase(),
        token,
        validDays: INVITATION_VALID_DAYS,
      });
    } catch (error) {
      console.error("Account invitation email failed:", error);
      return {
        success:
          "Account created, but the invitation email could not be sent. Deliver this temporary password securely; the user must change it at first sign-in.",
        temporaryPassword,
      };
    }

    return {
      success: `Account created. An activation link was emailed to ${parsed.data.email}; it expires in ${INVITATION_VALID_DAYS} days.`,
    };
  } catch (error) {
    if (error instanceof UserActionError) {
      return { error: error.message };
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        return { error: "That email or profile number is already in use." };
      }
      if (error.code === "P2003" || error.code === "P2025") {
        return { error: "A selected academic record is unavailable. Refresh and retry." };
      }
    }
    console.error("User provisioning failed:", error);
    return {
      error:
        error instanceof Error && error.message.includes("permissions are not configured")
          ? error.message
          : "We could not provision the account. Please try again.",
    };
  }
}

export async function updateUserStatus(
  _previousState: UserStatusActionState,
  formData: FormData,
): Promise<UserStatusActionState> {
  const parsed = z
    .object({
      userId: z.string().uuid(),
      status: z.enum(["ACTIVE", "INACTIVE", "SUSPENDED"]),
    })
    .safeParse({
      userId: readString(formData, "userId"),
      status: readString(formData, "status"),
    });
  if (!parsed.success) {
    return { error: "Choose a valid account status." };
  }

  try {
    const actor = await requirePermission("users.manage");
    if (parsed.data.userId === actor.id) {
      return { error: "You cannot change your own account status here." };
    }

    await prisma.$transaction(async (transaction) => {
      const target = await transaction.user.findUnique({
        where: { id: parsed.data.userId },
        select: {
          id: true,
          status: true,
          userRoles: {
            select: { role: { select: { name: true } } },
          },
        },
      });
      if (!target) {
        throw new UserActionError("This account is unavailable.");
      }
      if (target.userRoles.some(({ role }) => role.name === "ADMINISTRATOR")) {
        throw new UserActionError(
          "Administrator accounts cannot be changed from this screen.",
        );
      }
      if (target.status === parsed.data.status) {
        return;
      }

      await transaction.user.update({
        where: { id: target.id },
        data: { status: parsed.data.status },
      });
      if (parsed.data.status !== "ACTIVE") {
        await transaction.session.deleteMany({
          where: { userId: target.id },
        });
      }
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "USER_STATUS_CHANGED",
          entityType: "User",
          entityId: target.id,
          metadata: {
            from: target.status,
            to: parsed.data.status,
          },
        },
      });
    });

    revalidatePath("/admin/users");
    revalidatePath("/");
    return {};
  } catch (error) {
    if (error instanceof UserActionError) {
      return { error: error.message };
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2025") {
        return { error: "This account is unavailable. Refresh and retry." };
      }
    }
    console.error("User status update failed:", error);
    return { error: "We could not update this account. Please try again." };
  }
}

class UserActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserActionError";
  }
}
