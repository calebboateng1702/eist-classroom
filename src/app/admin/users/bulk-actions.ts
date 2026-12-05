"use server";

import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { Prisma } from "../../../../generated/prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/authorization";
import {
  generateTemporaryPassword,
  MAX_BULK_BYTES,
  parseStudentCsv,
} from "@/lib/bulk-student-import";
import {
  INVITATION_VALID_DAYS,
  createActivationToken,
} from "@/lib/account-invitation";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, rateLimitMessage } from "@/lib/rate-limit";
import { sendAccountInvitationEmail } from "@/lib/transactional-email";

export type BulkCredential = {
  email: string;
  firstName: string;
  lastName: string;
  studentNumber: string;
  temporaryPassword: string;
};

export type BulkProvisionState = {
  error?: string;
  errors?: string[];
  success?: string;
  credentials?: BulkCredential[];
};

class BulkImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BulkImportError";
  }
}

const HASH_CONCURRENCY = 8;

export async function bulkProvisionStudents(
  _previousState: BulkProvisionState,
  formData: FormData,
): Promise<BulkProvisionState> {
  const programmeId = z.string().uuid().safeParse(formData.get("programmeId"));
  if (!programmeId.success) {
    return { error: "Choose an active programme." };
  }
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { error: "Choose a CSV file to import." };
  }
  if (file.size > MAX_BULK_BYTES) {
    return { error: "The file is too large. Import at most 100 students per file." };
  }

  try {
    const actor = await requirePermission("users.manage");
    const limit = await checkRateLimit("bulk-provision", actor.id, {
      limit: 20,
      windowSeconds: 600,
    });
    if (!limit.allowed) {
      return { error: rateLimitMessage(limit.retryAfterSeconds) };
    }

    const parsed = parseStudentCsv(await file.text());
    if (!parsed.ok) {
      return {
        error: "Nothing was imported. Fix these problems and upload the file again.",
        errors: parsed.errors,
      };
    }
    const { rows } = parsed;

    const [existingUsers, existingStudents] = await Promise.all([
      prisma.user.findMany({
        where: { email: { in: rows.map((row) => row.email) } },
        select: { email: true },
      }),
      prisma.student.findMany({
        where: { studentNumber: { in: rows.map((row) => row.studentNumber) } },
        select: { studentNumber: true },
      }),
    ]);
    if (existingUsers.length > 0 || existingStudents.length > 0) {
      const takenEmails = new Set(existingUsers.map(({ email }) => email));
      const takenNumbers = new Set(existingStudents.map(({ studentNumber }) => studentNumber));
      const conflicts = rows.flatMap((row, index) => {
        const reasons = [
          takenEmails.has(row.email) ? "email already has an account" : null,
          takenNumbers.has(row.studentNumber) ? "student number is already in use" : null,
        ].filter((reason): reason is string => reason !== null);
        return reasons.length ? [`Row ${index + 2}: ${reasons.join("; ")}.`] : [];
      });
      return {
        error: "Nothing was imported. Some students already exist.",
        errors: conflicts.slice(0, 20),
      };
    }

    const credentials: (BulkCredential & { id: string; passwordHash: string })[] = [];
    for (let start = 0; start < rows.length; start += HASH_CONCURRENCY) {
      const chunk = await Promise.all(
        rows.slice(start, start + HASH_CONCURRENCY).map(async (row) => {
          const temporaryPassword = generateTemporaryPassword();
          return {
            ...row,
            id: randomUUID(),
            temporaryPassword,
            passwordHash: await hashPassword(temporaryPassword),
          };
        }),
      );
      credentials.push(...chunk);
    }

    await prisma.$transaction(
      async (transaction) => {
        const role = await transaction.role.findUnique({
          where: { name: "STUDENT" },
          select: { id: true, permissions: { select: { permissionId: true } } },
        });
        if (!role || role.permissions.length === 0) {
          throw new BulkImportError(
            "Role permissions are not configured. Run npm run db:seed first.",
          );
        }
        const programme = await transaction.programme.findFirst({
          where: { id: programmeId.data, isActive: true },
          select: { id: true },
        });
        if (!programme) {
          throw new BulkImportError("Choose an active programme.");
        }

        for (const student of credentials) {
          await transaction.user.create({
            data: {
              id: student.id,
              email: student.email,
              firstName: student.firstName,
              lastName: student.lastName,
              emailVerified: true,
              status: "ACTIVE",
              mustChangePassword: true,
              userRoles: { create: { roleId: role.id } },
              accounts: {
                create: {
                  id: randomUUID(),
                  accountId: student.id,
                  providerId: "credential",
                  password: student.passwordHash,
                },
              },
              studentProfile: {
                create: {
                  studentNumber: student.studentNumber,
                  programmeId: programme.id,
                },
              },
            },
            select: { id: true },
          });
        }

        await transaction.auditLog.createMany({
          data: [
            ...credentials.map((student) => ({
              actorId: actor.id,
              action: "USER_PROVISIONED",
              entityType: "User",
              entityId: student.id,
              metadata: { role: "STUDENT", email: student.email, via: "BULK_IMPORT" },
            })),
            {
              actorId: actor.id,
              action: "USER_BULK_PROVISIONED",
              entityType: "Programme",
              entityId: programme.id,
              metadata: { role: "STUDENT", count: credentials.length },
            },
          ],
        });
      },
      { timeout: 60_000, maxWait: 10_000 },
    );

    revalidatePath("/admin/users");
    revalidatePath("/admin/academics");
    // Email an activation link to every student. Only students whose
    // invitation could not be delivered keep a fallback temporary password.
    const failed: typeof credentials = [];
    for (let start = 0; start < credentials.length; start += 5) {
      await Promise.all(
        credentials.slice(start, start + 5).map(async (student) => {
          try {
            const token = await createActivationToken(student.id);
            await sendAccountInvitationEmail({
              to: student.email,
              recipientName: student.firstName,
              roleLabel: "student",
              token,
              validDays: INVITATION_VALID_DAYS,
            });
          } catch (error) {
            console.error("Bulk invitation email failed:", {
              userId: student.id,
              error: error instanceof Error ? error.message : "Unknown error",
            });
            failed.push(student);
          }
        }),
      );
    }

    const invited = credentials.length - failed.length;
    return {
      success:
        `${credentials.length} student account${credentials.length === 1 ? "" : "s"} created. ` +
        `${invited} activation email${invited === 1 ? "" : "s"} sent (links expire in ${INVITATION_VALID_DAYS} days).` +
        (failed.length
          ? ` ${failed.length} could not be emailed: download their temporary passwords now, they are shown once.`
          : ""),
      credentials: failed.length
        ? failed.map(
            ({ email, firstName, lastName, studentNumber, temporaryPassword }) => ({
              email,
              firstName,
              lastName,
              studentNumber,
              temporaryPassword,
            }),
          )
        : undefined,
    };
  } catch (error) {
    if (error instanceof BulkImportError) {
      return { error: error.message };
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        return {
          error:
            "Nothing was imported. An email or student number was taken while importing. Try again.",
        };
      }
      if (error.code === "P2003" || error.code === "P2025") {
        return { error: "The selected programme is unavailable. Refresh and retry." };
      }
    }
    if (error instanceof Error && error.name === "AuthorizationError") {
      return { error: "You do not have permission to provision accounts." };
    }
    console.error("Bulk student provisioning failed:", error);
    return { error: "We could not import the students. Nothing was created. Please try again." };
  }
}
