"use server";

import { createHash, randomBytes } from "node:crypto";
import { Prisma } from "../../../generated/prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, rateLimitMessage } from "@/lib/rate-limit";
import { getRequestAuditContext } from "@/lib/request-audit-context";
import {
  canManageAttendance,
  isDuplicateAttendanceError,
  isQrAttendanceWindowValid,
  isStudentEnrolledForOffering,
  isValidManualAttendanceReason,
} from "@/lib/attendance-policy";

export type AttendanceActionState = {
  error?: string;
  success?: string;
  qrToken?: string;
  qrExpiresAt?: string;
  sessionId?: string;
};

class AttendanceActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AttendanceActionError";
  }
}

const uuidSchema = z.string().uuid();
const QR_TOKEN_TTL_MS = 30_000;
const titleSchema = z.string().trim().min(2).max(120);
const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{40,64}$/);
const localDateTimeSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Enter a valid local date and time.")
  .refine((value) => {
    const parsedDate = new Date(`${value}:00.000Z`);
    return (
      !Number.isNaN(parsedDate.getTime()) &&
      parsedDate.toISOString().slice(0, 16) === value
    );
  }, "Enter a valid local date and time.")
  .transform((value) => new Date(`${value}:00.000Z`));

const attendanceStatuses = [
  "PRESENT",
  "LATE",
  "ABSENT",
  "EXCUSED",
  "PENDING_VERIFICATION",
  "MANUAL_OVERRIDE",
] as const;

const createSessionSchema = z.object({
  courseOfferingId: uuidSchema,
  title: titleSchema,
  startsAt: localDateTimeSchema,
  endsAt: localDateTimeSchema,
});

const recordSchema = z.object({
  sessionId: uuidSchema,
  studentId: uuidSchema,
  status: z.enum(attendanceStatuses),
  reason: z
    .string()
    .trim()
    .refine(isValidManualAttendanceReason, "Enter a reason for the manual attendance record."),
});

const sessionIdSchema = uuidSchema;

function readString(formData: FormData, field: string) {
  const value = formData.get(field);
  return typeof value === "string" ? value : "";
}

function makeQrToken() {
  return randomBytes(32).toString("base64url");
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function getQrTokenExpiry(now: Date, sessionEndsAt: Date) {
  return new Date(Math.min(now.getTime() + QR_TOKEN_TTL_MS, sessionEndsAt.getTime()));
}

async function getStaffActor(courseOfferingId: string) {
  const user = await getCurrentUser();

  if (!user) {
    throw new AttendanceActionError("Your session has expired. Sign in again.");
  }

  if (user.permissions.includes("attendance.manage")) {
    return user;
  }
  if (!user.permissions.includes("attendance.record")) {
    throw new AttendanceActionError(
      "You do not have permission to manage attendance.",
    );
  }

  const assigned = await assertOfferingAssignment(user.id, courseOfferingId);
  if (!canManageAttendance(user.permissions, assigned)) {
    throw new AttendanceActionError(
      "You can only manage attendance for your assigned course offerings.",
    );
  }
  return user;
}

async function assertOfferingAssignment(userId: string, courseOfferingId: string) {
  const assignment = await prisma.courseStaff.findUnique({
    where: {
      courseOfferingId_userId: {
        courseOfferingId,
        userId,
      },
    },
    select: { id: true },
  });

  return Boolean(assignment);
}

async function getSessionManager(sessionId: string) {
  const user = await getCurrentUser();

  if (!user) {
    throw new AttendanceActionError("Your session has expired. Sign in again.");
  }

  if (
    !user.permissions.includes("attendance.manage") &&
    !user.permissions.includes("attendance.record")
  ) {
    throw new AttendanceActionError(
      "You do not have permission to manage attendance.",
    );
  }

  const session = await prisma.attendanceSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      courseOfferingId: true,
      isOpen: true,
      startsAt: true,
      endsAt: true,
      classId: true,
      courseOffering: {
        select: {
          academicYearId: true,
        },
      },
    },
  });

  if (!session) {
    throw new AttendanceActionError("This attendance session is unavailable.");
  }

  if (!user.permissions.includes("attendance.manage")) {
    const assigned = await assertOfferingAssignment(user.id, session.courseOfferingId);
    if (!canManageAttendance(user.permissions, assigned)) {
      throw new AttendanceActionError(
        "You can only manage attendance for your assigned course offerings.",
      );
    }
  }
  return { user, session };
}

function actionError(error: unknown): AttendanceActionState {
  if (error instanceof AttendanceActionError) {
    return { error: error.message };
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (isDuplicateAttendanceError(error)) {
      return {
        error: "Attendance was already recorded. Refresh to see the latest record.",
      };
    }

    if (error.code === "P2003" || error.code === "P2025") {
      return {
        error: "A selected record is no longer available. Refresh and try again.",
      };
    }
  }

  console.error("Attendance action failed:", error);
  return { error: "We could not save the attendance change. Please try again." };
}

export async function createAttendanceSession(
  _previousState: AttendanceActionState,
  formData: FormData,
): Promise<AttendanceActionState> {
  const parsed = createSessionSchema.safeParse({
    courseOfferingId: readString(formData, "courseOfferingId"),
    title: readString(formData, "title"),
    startsAt: readString(formData, "startsAt"),
    endsAt: readString(formData, "endsAt"),
  });

  if (!parsed.success) {
    return {
      error: parsed.error.issues.map((issue) => issue.message).join(" "),
    };
  }

  const { startsAt, endsAt } = parsed.data;
  const now = new Date();

  if (startsAt >= endsAt) {
    return { error: "The session end time must be after its start time." };
  }

  if (endsAt.getTime() - startsAt.getTime() > 24 * 60 * 60 * 1000) {
    return { error: "Attendance sessions cannot be longer than 24 hours." };
  }

  if (endsAt <= now) {
    return { error: "The session end time must be in the future." };
  }

  try {
    const actor = await getStaffActor(parsed.data.courseOfferingId);
    const token = makeQrToken();
    const tokenHash = hashToken(token);

    const createdSession = await prisma.$transaction(async (transaction) => {
      const offering = await transaction.courseOffering.findFirst({
        where: {
          id: parsed.data.courseOfferingId,
          course: { isActive: true },
          academicClass: { isActive: true },
        },
        select: {
          id: true,
          classId: true,
          academicYearId: true,
        },
      });

      if (!offering) {
        throw new AttendanceActionError(
          "Choose an active course offering.",
        );
      }

      const createdSession = await transaction.attendanceSession.create({
        data: {
          courseOfferingId: offering.id,
          classId: offering.classId,
          title: parsed.data.title,
          startsAt,
          endsAt,
          qrTokens: {
            create: {
              tokenHash,
              expiresAt: getQrTokenExpiry(now, endsAt),
            },
          },
        },
        select: { id: true },
      });

      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "ATTENDANCE_SESSION_CREATED",
          entityType: "AttendanceSession",
          entityId: createdSession.id,
          metadata: {
            courseOfferingId: offering.id,
            academicYearId: offering.academicYearId,
            startsAt: startsAt.toISOString(),
            endsAt: endsAt.toISOString(),
          },
        },
      });

      return createdSession;
    });

    revalidatePath("/attendance");
    revalidatePath("/admin/academics");
    return {
      success: "Attendance session created. Share the QR code with enrolled students.",
      qrToken: token,
      qrExpiresAt: getQrTokenExpiry(now, endsAt).toISOString(),
      sessionId: createdSession.id,
    };
  } catch (error) {
    return actionError(error);
  }
}

export async function recordManualAttendance(
  _previousState: AttendanceActionState,
  formData: FormData,
): Promise<AttendanceActionState> {
  const parsed = recordSchema.safeParse({
    sessionId: readString(formData, "sessionId"),
    studentId: readString(formData, "studentId"),
    status: readString(formData, "status"),
    reason: readString(formData, "reason"),
  });

  if (!parsed.success) {
    return {
      error: parsed.error.issues.map((issue) => issue.message).join(" "),
    };
  }

  try {
    const { user, session } = await getSessionManager(parsed.data.sessionId);
    const now = new Date();

    await prisma.$transaction(async (transaction) => {
      const enrollment = await transaction.classEnrollment.findFirst({
        where: {
          studentId: parsed.data.studentId,
          academicYearId: session.courseOffering.academicYearId,
          student: {
            user: {
              status: "ACTIVE",
              userRoles: { some: { role: { name: "STUDENT" } } },
            },
          },
        },
        select: { classId: true, academicYearId: true, isActive: true },
      });

      if (
        !isStudentEnrolledForOffering(enrollment, {
          classId: session.classId,
          academicYearId: session.courseOffering.academicYearId,
        })
      ) {
        throw new AttendanceActionError(
          "This student is not actively enrolled in the session's class and academic year.",
        );
      }

      const existing = await transaction.attendanceRecord.findUnique({
        where: {
          sessionId_studentId: {
            sessionId: session.id,
            studentId: parsed.data.studentId,
          },
        },
        select: { id: true, markedAt: true },
      });
      let recordId = existing?.id;

      if (existing) {
        const updated = await transaction.attendanceRecord.updateMany({
          where: {
            id: existing.id,
            markedAt: existing.markedAt,
          },
          data: {
            status: parsed.data.status,
            method: "MANUAL",
            markedAt: now,
            markedById: user.id,
            overrideReason: parsed.data.reason,
            verifiedAt:
              parsed.data.status === "PRESENT" || parsed.data.status === "LATE"
                ? now
                : null,
          },
        });

        if (updated.count !== 1) {
          throw new AttendanceActionError(
            "This attendance record changed in another request. Refresh before updating it.",
          );
        }
      } else {
        const created = await transaction.attendanceRecord.create({
          data: {
            sessionId: session.id,
            studentId: parsed.data.studentId,
            status: parsed.data.status,
            method: "MANUAL",
            markedAt: now,
            markedById: user.id,
            overrideReason: parsed.data.reason,
            verifiedAt:
              parsed.data.status === "PRESENT" || parsed.data.status === "LATE"
                ? now
                : null,
          },
          select: { id: true },
        });
        recordId = created.id;
      }

      await transaction.auditLog.create({
        data: {
          actorId: user.id,
          action: existing
            ? "ATTENDANCE_RECORD_UPDATED"
            : "ATTENDANCE_RECORD_CREATED",
          entityType: "AttendanceRecord",
          entityId: recordId,
          metadata: {
            sessionId: session.id,
            studentId: parsed.data.studentId,
            status: parsed.data.status,
            method: "MANUAL",
            reason: parsed.data.reason,
          },
        },
      });
    });

    revalidatePath("/attendance");
    return { success: "Attendance record saved." };
  } catch (error) {
    return actionError(error);
  }
}

async function rotateAttendanceQrForSession(
  sessionId: string,
): Promise<AttendanceActionState> {
  try {
    const { user, session } = await getSessionManager(sessionId);
    const limit = await checkRateLimit("qr-rotate", `${user.id}:${session.id}`, {
      limit: 10,
      windowSeconds: 60,
    });
    if (!limit.allowed) {
      throw new AttendanceActionError(rateLimitMessage(limit.retryAfterSeconds));
    }

    const now = new Date();

    if (!session.isOpen || session.endsAt <= now) {
      throw new AttendanceActionError(
        "QR codes can only be rotated for an open attendance session.",
      );
    }

    const token = makeQrToken();
    const expiresAt = getQrTokenExpiry(now, session.endsAt);
    const requestContext = await getRequestAuditContext();

    await prisma.$transaction(async (transaction) => {
      const activeSession = await transaction.attendanceSession.updateMany({
        where: {
          id: session.id,
          isOpen: true,
          endsAt: { gt: now },
        },
        data: { isOpen: true },
      });

      if (activeSession.count !== 1) {
        throw new AttendanceActionError(
          "The attendance session has closed. Refresh before rotating its QR code.",
        );
      }

      await transaction.qrToken.updateMany({
        where: { sessionId: session.id, revokedAt: null },
        data: { revokedAt: now },
      });

      await transaction.qrToken.create({
        data: {
          sessionId: session.id,
          tokenHash: hashToken(token),
          expiresAt,
        },
      });

      await transaction.auditLog.create({
        data: {
          actorId: user.id,
          action: "ATTENDANCE_QR_ROTATED",
          entityType: "AttendanceSession",
          entityId: session.id,
          ipAddress: requestContext.ipAddress,
          metadata: {
            expiresAt: expiresAt.toISOString(),
            userAgent: requestContext.userAgent,
          },
        },
      });
    });

    revalidatePath("/attendance");
    return {
      success: "QR code rotated. The previous code is no longer valid.",
      qrToken: token,
      qrExpiresAt: expiresAt.toISOString(),
      sessionId: session.id,
    };
  } catch (error) {
    return actionError(error);
  }
}

export async function rotateAttendanceQr(
  _previousState: AttendanceActionState,
  formData: FormData,
): Promise<AttendanceActionState> {
  const parsedSessionId = sessionIdSchema.safeParse(readString(formData, "sessionId"));
  if (!parsedSessionId.success) {
    return { error: "Choose a valid attendance session." };
  }
  return rotateAttendanceQrForSession(parsedSessionId.data);
}

export async function rotateAttendanceQrToken(
  sessionId: string,
): Promise<AttendanceActionState> {
  const parsedSessionId = sessionIdSchema.safeParse(sessionId);
  if (!parsedSessionId.success) {
    return { error: "Choose a valid attendance session." };
  }
  return rotateAttendanceQrForSession(parsedSessionId.data);
}

export async function closeAttendanceSession(
  _previousState: AttendanceActionState,
  formData: FormData,
): Promise<AttendanceActionState> {
  const parsedSessionId = sessionIdSchema.safeParse(
    readString(formData, "sessionId"),
  );

  if (!parsedSessionId.success) {
    return { error: "Choose a valid attendance session." };
  }

  try {
    const { user, session } = await getSessionManager(parsedSessionId.data);
    const now = new Date();

    if (!session.isOpen) {
      throw new AttendanceActionError("This attendance session is already closed.");
    }

    await prisma.$transaction(async (transaction) => {
      const closed = await transaction.attendanceSession.updateMany({
        where: { id: session.id, isOpen: true },
        data: { isOpen: false },
      });

      if (closed.count !== 1) {
        throw new AttendanceActionError(
          "The session changed in another request. Refresh and try again.",
        );
      }

      await transaction.qrToken.updateMany({
        where: { sessionId: session.id, revokedAt: null },
        data: { revokedAt: now },
      });

      await transaction.auditLog.create({
        data: {
          actorId: user.id,
          action: "ATTENDANCE_SESSION_CLOSED",
          entityType: "AttendanceSession",
          entityId: session.id,
        },
      });
    });

    revalidatePath("/attendance");
    return { success: "Attendance session closed and QR code revoked." };
  } catch (error) {
    return actionError(error);
  }
}

export async function submitQrAttendance(tokenValue: string): Promise<AttendanceActionState> {
  const parsedToken = tokenSchema.safeParse(tokenValue);

  if (!parsedToken.success) {
    return { error: "The QR code is invalid or unreadable." };
  }

  try {
    const user = await getCurrentUser();

    if (!user) {
      return { error: "Your session has expired. Sign in again." };
    }

    if (!user.permissions.includes("attendance.view.own")) {
      return { error: "Only students can check in using a student QR code." };
    }

    const limit = await checkRateLimit("qr-check-in", user.id, {
      limit: 5,
      windowSeconds: 60,
    });
    if (!limit.allowed) {
      return { error: rateLimitMessage(limit.retryAfterSeconds) };
    }

    const student = await prisma.student.findFirst({
      where: {
        userId: user.id,
        user: {
          status: "ACTIVE",
          userRoles: { some: { role: { name: "STUDENT" } } },
        },
      },
      select: { id: true },
    });

    if (!student) {
      throw new AttendanceActionError(
        "Your account does not have an active student profile.",
      );
    }

    const now = new Date();
    const tokenHash = hashToken(parsedToken.data);
    const requestContext = await getRequestAuditContext();

    await prisma.$transaction(async (transaction) => {
      const qrToken = await transaction.qrToken.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          sessionId: true,
          expiresAt: true,
          revokedAt: true,
          session: {
            select: {
              title: true,
              isOpen: true,
              startsAt: true,
              endsAt: true,
              courseOffering: {
                select: {
                  classId: true,
                  academicYearId: true,
                  course: { select: { code: true } },
                },
              },
            },
          },
        },
      });

      if (
        !qrToken ||
        !isQrAttendanceWindowValid(
          {
            expiresAt: qrToken.expiresAt,
            revokedAt: qrToken.revokedAt,
            sessionOpen: qrToken.session.isOpen,
            startsAt: qrToken.session.startsAt,
            endsAt: qrToken.session.endsAt,
          },
          now,
        )
      ) {
        throw new AttendanceActionError(
          "This QR code is expired, revoked, or outside its attendance window.",
        );
      }

      const activeSession = await transaction.attendanceSession.updateMany({
        where: {
          id: qrToken.sessionId,
          isOpen: true,
          startsAt: { lte: now },
          endsAt: { gt: now },
        },
        data: { isOpen: true },
      });

      if (activeSession.count !== 1) {
        throw new AttendanceActionError(
          "This attendance session is no longer accepting check-ins.",
        );
      }

      const enrollment = await transaction.classEnrollment.findFirst({
        where: {
          studentId: student.id,
          academicYearId: qrToken.session.courseOffering.academicYearId,
        },
        select: { classId: true, academicYearId: true, isActive: true },
      });

      if (
        !isStudentEnrolledForOffering(enrollment, {
          classId: qrToken.session.courseOffering.classId,
          academicYearId: qrToken.session.courseOffering.academicYearId,
        })
      ) {
        throw new AttendanceActionError(
          "You are not enrolled in this class for the session's academic year.",
        );
      }

      const attendanceRecord = await transaction.attendanceRecord.create({
        data: {
          sessionId: qrToken.sessionId,
          studentId: student.id,
          status: "PRESENT",
          method: "QR_CODE",
          markedAt: now,
          verifiedAt: now,
        },
        select: { id: true },
      });

      await transaction.auditLog.create({
        data: {
          actorId: user.id,
          action: "ATTENDANCE_QR_CHECK_IN",
          entityType: "AttendanceRecord",
          entityId: attendanceRecord.id,
          ipAddress: requestContext.ipAddress,
          metadata: {
            sessionId: qrToken.sessionId,
            studentId: student.id,
            courseCode: qrToken.session.courseOffering.course.code,
            method: "QR_CODE",
            userAgent: requestContext.userAgent,
          },
        },
      });
    });

    revalidatePath("/attendance");
    return { success: "Your attendance has been recorded." };
  } catch (error) {
    return actionError(error);
  }
}
