"use server";

import { Prisma } from "../../../generated/prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, rateLimitMessage } from "@/lib/rate-limit";
import {
  createWorkspaceNotifications,
  emailWorkspaceNotification,
  type NotificationRecipient,
} from "@/lib/notification-delivery";
import {
  deletePrivateDocument,
  uploadPrivateDocument,
  validateDocumentFile,
} from "@/lib/private-file-storage";

export type AssignmentActionState = {
  error?: string;
  success?: string;
};

class AssignmentActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AssignmentActionError";
  }
}

const uuidSchema = z.string().uuid();
const titleSchema = z.string().trim().min(2).max(160);
const assignmentSchema = z.object({
  courseOfferingId: uuidSchema,
  title: titleSchema,
  instructions: z.string().trim().min(5).max(10000),
  maxScore: z.number().finite().positive().max(100000),
  dueAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    .refine((value) => {
      const date = new Date(`${value}:00.000Z`);
      return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 16) === value;
    }, "Enter a valid due date.")
    .transform((value) => new Date(`${value}:00.000Z`))
    .optional()
    .or(z.literal("").transform(() => undefined)),
});

const submissionSchema = z.object({
  assignmentId: uuidSchema,
  content: z.string().trim().max(50000),
  intent: z.enum(["draft", "submit"]),
});

const gradeSchema = z.object({
  submissionId: uuidSchema,
  score: z.string().trim().regex(/^\d+(\.\d{1,2})?$/, "Enter a valid score.")
    .transform(Number),
  comments: z.string().trim().max(5000),
});

function readString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function validationMessage(error: z.ZodError) {
  return [...new Set(error.issues.map((issue) => issue.message))].join(" ");
}

async function getAssignmentManager(courseOfferingId: string) {
  const user = await getCurrentUser();

  if (!user) {
    throw new AssignmentActionError("Your session has expired. Sign in again.");
  }

  if (user.permissions.includes("assignments.manage")) {
    return user;
  }

  if (!user.permissions.includes("assignments.manage.assigned")) {
    throw new AssignmentActionError("You do not have permission to manage assignments.");
  }

  const assignment = await prisma.courseStaff.findUnique({
    where: {
      courseOfferingId_userId: {
        courseOfferingId,
        userId: user.id,
      },
    },
    select: { id: true },
  });

  if (!assignment) {
    throw new AssignmentActionError(
      "You can only manage assignments for course offerings assigned to you.",
    );
  }

  return user;
}

async function getSubmissionManager(submissionId: string) {
  const user = await getCurrentUser();

  if (!user) {
    throw new AssignmentActionError("Your session has expired. Sign in again.");
  }

  if (
    !user.permissions.includes("assignments.manage") &&
    !user.permissions.includes("assignments.manage.assigned")
  ) {
    throw new AssignmentActionError("You do not have permission to grade assignments.");
  }

  const canManageAll = user.permissions.includes("assignments.manage");
  const submission = await prisma.assignmentSubmission.findFirst({
    where: {
      id: submissionId,
      ...(canManageAll
        ? {}
        : { assignment: { courseOffering: { staff: { some: { userId: user.id } } } } }),
    },
    select: {
      id: true,
      assignment: { select: { courseOfferingId: true, maxScore: true } },
    },
  });

  if (!submission) {
    throw new AssignmentActionError("This submission is unavailable.");
  }

  return { user, submission };
}

function actionError(error: unknown): AssignmentActionState {
  if (error instanceof AssignmentActionError) {
    return { error: error.message };
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      return { error: "This submission changed in another request. Refresh and retry." };
    }
    if (error.code === "P2003" || error.code === "P2025") {
      return { error: "A selected record is no longer available. Refresh and try again." };
    }
  }

  console.error("Assignment action failed:", error);
  return { error: "We could not save the assignment change. Please try again." };
}

export async function createAssignment(
  _previousState: AssignmentActionState,
  formData: FormData,
): Promise<AssignmentActionState> {
  const rawDueAt = readString(formData, "dueAt").trim();
  const parsed = assignmentSchema.safeParse({
    courseOfferingId: readString(formData, "courseOfferingId"),
    title: readString(formData, "title"),
    instructions: readString(formData, "instructions"),
    maxScore: Number(readString(formData, "maxScore")),
    dueAt: rawDueAt || undefined,
  });

  if (!parsed.success) {
    return { error: validationMessage(parsed.error) };
  }

  try {
    const actor = await getAssignmentManager(parsed.data.courseOfferingId);
    const isPublished = formData.get("publishNow") === "on";
    const now = new Date();
    const { dueAt, ...assignmentData } = parsed.data;

    if (isPublished && dueAt && dueAt <= now) {
      throw new AssignmentActionError(
        "A published assignment's due date must be in the future.",
      );
    }

    const notificationRecipients = await prisma.$transaction(async (transaction) => {
      const offering = await transaction.courseOffering.findFirst({
        where: {
          id: assignmentData.courseOfferingId,
          course: { isActive: true },
          academicClass: { isActive: true },
          ...(actor.permissions.includes("assignments.manage")
            ? {}
            : { staff: { some: { userId: actor.id } } }),
        },
        select: {
          id: true,
          academicYearId: true,
          classId: true,
          course: { select: { code: true, title: true } },
        },
      });

      if (!offering) {
        throw new AssignmentActionError("Choose an active course offering.");
      }

      const assignment = await transaction.assignment.create({
        data: {
          ...assignmentData,
          dueAt,
          createdById: actor.id,
          publishedAt: isPublished ? now : null,
        },
        select: { id: true },
      });

      const recipients = isPublished
        ? await transaction.classEnrollment.findMany({
            where: {
              classId: offering.classId,
              academicYearId: offering.academicYearId,
              isActive: true,
              student: {
                user: {
                  status: "ACTIVE",
                  userRoles: { some: { role: { name: "STUDENT" } } },
                },
              },
            },
            select: {
              student: {
                select: {
                  user: {
                    select: { id: true, email: true, firstName: true, lastName: true },
                  },
                },
              },
            },
          }).then((enrollments) =>
            enrollments.map(({ student }) => student.user),
          )
        : [];
      if (isPublished) {
        await createWorkspaceNotifications(transaction, recipients, {
          type: "ASSIGNMENT",
          title: `New assignment: ${assignmentData.title}`,
          message: `A new assignment was published for ${offering.course.code} ${offering.course.title}.`,
        });
      }

      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: isPublished ? "ASSIGNMENT_PUBLISHED" : "ASSIGNMENT_CREATED",
          entityType: "Assignment",
          entityId: assignment.id,
          metadata: {
            courseOfferingId: offering.id,
            classId: offering.classId,
            academicYearId: offering.academicYearId,
            title: assignmentData.title,
            maxScore: assignmentData.maxScore,
            dueAt: dueAt?.toISOString() ?? null,
          },
        },
      });
      return recipients;
    });

    if (isPublished) {
      await emailWorkspaceNotification(
        notificationRecipients,
        {
          type: "ASSIGNMENT",
          title: `New assignment: ${assignmentData.title}`,
          message: `A new assignment was published for your course.`,
        },
        "/assignments",
      );
    }

    revalidatePath("/assignments");
    revalidatePath("/");
    return {
      success: isPublished
        ? "Assignment published for enrolled students."
        : "Assignment saved as a draft.",
    };
  } catch (error) {
    return actionError(error);
  }
}

export async function publishAssignment(
  _previousState: AssignmentActionState,
  formData: FormData,
): Promise<AssignmentActionState> {
  const parsedId = uuidSchema.safeParse(readString(formData, "assignmentId"));
  if (!parsedId.success) {
    return { error: "Choose a valid assignment." };
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      throw new AssignmentActionError("Your session has expired. Sign in again.");
    }

    const canManageAll = user.permissions.includes("assignments.manage");
    if (
      !canManageAll &&
      !user.permissions.includes("assignments.manage.assigned")
    ) {
      throw new AssignmentActionError("You do not have permission to publish assignments.");
    }

    const assignment = await prisma.assignment.findFirst({
      where: {
        id: parsedId.data,
        courseOffering: {
          course: { isActive: true },
          academicClass: { isActive: true },
          ...(canManageAll ? {} : { staff: { some: { userId: user.id } } }),
        },
      },
      select: {
        id: true,
        title: true,
        dueAt: true,
        courseOffering: {
          select: {
            classId: true,
            academicYearId: true,
            course: { select: { code: true, title: true } },
          },
        },
      },
    });

    if (!assignment) {
      throw new AssignmentActionError("This assignment is unavailable.");
    }

    const now = new Date();
    if (assignment.dueAt && assignment.dueAt <= now) {
      throw new AssignmentActionError(
        "Set a future due date before publishing this assignment.",
      );
    }

    const notificationRecipients = await prisma.$transaction(async (transaction) => {
      const published = await transaction.assignment.updateMany({
        where: {
          id: assignment.id,
          publishedAt: null,
          OR: [{ dueAt: null }, { dueAt: { gt: now } }],
        },
        data: { publishedAt: now },
      });

      if (published.count !== 1) {
        throw new AssignmentActionError(
          "This assignment was changed in another request. Refresh and try again.",
        );
      }

      const recipients = await transaction.classEnrollment.findMany({
        where: {
          classId: assignment.courseOffering.classId,
          academicYearId: assignment.courseOffering.academicYearId,
          isActive: true,
          student: {
            user: {
              status: "ACTIVE",
              userRoles: { some: { role: { name: "STUDENT" } } },
            },
          },
        },
        select: {
          student: {
            select: {
              user: {
                select: { id: true, email: true, firstName: true, lastName: true },
              },
            },
          },
        },
      }).then((enrollments) => enrollments.map(({ student }) => student.user));
      await createWorkspaceNotifications(transaction, recipients, {
        type: "ASSIGNMENT",
        title: `New assignment: ${assignment.title}`,
        message: `A new assignment was published for ${assignment.courseOffering.course.code} ${assignment.courseOffering.course.title}.`,
      });

      await transaction.auditLog.create({
        data: {
          actorId: user.id,
          action: "ASSIGNMENT_PUBLISHED",
          entityType: "Assignment",
          entityId: assignment.id,
        },
      });
      return recipients;
    });

    await emailWorkspaceNotification(
      notificationRecipients,
      {
        type: "ASSIGNMENT",
        title: `New assignment: ${assignment.title}`,
        message: `A new assignment was published for your course.`,
      },
      "/assignments",
    );

    revalidatePath("/assignments");
    revalidatePath("/");
    return { success: "Assignment published for enrolled students." };
  } catch (error) {
    return actionError(error);
  }
}

export async function saveAssignmentSubmission(
  _previousState: AssignmentActionState,
  formData: FormData,
): Promise<AssignmentActionState> {
  const parsed = submissionSchema.safeParse({
    assignmentId: readString(formData, "assignmentId"),
    content: readString(formData, "content"),
    intent: readString(formData, "intent"),
  });

  if (!parsed.success) {
    return { error: validationMessage(parsed.error) };
  }

  let uploadedDocument: Awaited<ReturnType<typeof uploadPrivateDocument>> | null = null;
  let submissionSaved = false;
  try {
    const user = await getCurrentUser();
    if (!user) {
      throw new AssignmentActionError("Your session has expired. Sign in again.");
    }
    if (!user.permissions.includes("assignments.submit.own")) {
      throw new AssignmentActionError("You do not have permission to submit assignments.");
    }

    const uploadLimit = await checkRateLimit("assignment-submission", user.id, {
      limit: 20,
      windowSeconds: 10 * 60,
    });
    if (!uploadLimit.allowed) {
      throw new AssignmentActionError(rateLimitMessage(uploadLimit.retryAfterSeconds));
    }

    let file: File | null = null;
    let contentType: string | null = null;
    try {
      const validatedFile = await validateDocumentFile(formData.get("file"));
      file = validatedFile?.file ?? null;
      contentType = validatedFile?.contentType ?? null;
    } catch (error) {
      throw new AssignmentActionError(
        error instanceof Error ? error.message : "The selected file is invalid.",
      );
    }
    if (!parsed.data.content && !file) {
      throw new AssignmentActionError("Write a response or attach a document.");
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
      throw new AssignmentActionError("Your account does not have an active student profile.");
    }

    const assignment = await prisma.assignment.findFirst({
      where: {
        id: parsed.data.assignmentId,
        publishedAt: { not: null },
        courseOffering: { academicClass: { isActive: true } },
      },
      select: {
        id: true,
        title: true,
        dueAt: true,
        courseOffering: {
          select: {
            id: true,
            classId: true,
            academicYearId: true,
            course: { select: { code: true, title: true } },
          },
        },
      },
    });

    if (!assignment) {
      throw new AssignmentActionError("This published assignment is unavailable.");
    }

    const now = new Date();
    const isLate = assignment.dueAt !== null && now > assignment.dueAt;
    const status: "DRAFT" | "SUBMITTED" | "LATE" =
      parsed.data.intent === "draft"
        ? "DRAFT"
        : isLate
          ? "LATE"
          : "SUBMITTED";

    const enrollment = await prisma.classEnrollment.findFirst({
      where: {
        studentId: student.id,
        classId: assignment.courseOffering.classId,
        academicYearId: assignment.courseOffering.academicYearId,
        isActive: true,
      },
      select: { id: true },
    });
    if (!enrollment) {
      throw new AssignmentActionError(
        "You are not actively enrolled in this course's class.",
      );
    }

    if (file && contentType) {
      try {
        uploadedDocument = await uploadPrivateDocument(
          `submissions/${assignment.id}/${student.id}`,
          file,
          contentType,
        );
      } catch (error) {
        throw new AssignmentActionError(
          error instanceof Error ? error.message : "The document upload failed.",
        );
      }
    }

    let previousFileKey: string | null = null;
    let notificationRecipients: NotificationRecipient[] = [];
    await prisma.$transaction(async (transaction) => {
      const existing = await transaction.assignmentSubmission.findUnique({
        where: {
          assignmentId_studentId: {
            assignmentId: assignment.id,
            studentId: student.id,
          },
        },
        select: { id: true, status: true, updatedAt: true, fileUrl: true },
      });

      if (!parsed.data.content && !uploadedDocument && !existing?.fileUrl) {
        throw new AssignmentActionError("Write a response or attach a document.");
      }
      if (
        parsed.data.intent === "draft" &&
        existing &&
        !["DRAFT", "RETURNED"].includes(existing.status)
      ) {
        throw new AssignmentActionError(
          "This submission has already been submitted. Use Submit to replace your response.",
        );
      }
      if (existing?.status === "GRADED") {
        throw new AssignmentActionError(
          "This submission has been graded and cannot be changed.",
        );
      }

      let submissionId: string;
      const submissionData = {
        content: parsed.data.content || null,
        status,
        submittedAt: parsed.data.intent === "submit" ? now : null,
        ...(uploadedDocument
          ? {
              fileUrl: uploadedDocument.key,
              fileName: uploadedDocument.fileName,
            }
          : {}),
      };

      if (existing) {
        submissionId = existing.id;
        if (uploadedDocument && existing.fileUrl) {
          previousFileKey = existing.fileUrl;
        }
        const updated = await transaction.assignmentSubmission.updateMany({
          where: {
            id: existing.id,
            status: existing.status,
            updatedAt: existing.updatedAt,
          },
          data: submissionData,
        });

        if (updated.count !== 1) {
          throw new AssignmentActionError(
            "This submission changed in another request. Refresh before updating it.",
          );
        }
      } else {
        const created = await transaction.assignmentSubmission.create({
          data: {
            ...submissionData,
            assignmentId: assignment.id,
            studentId: student.id,
            fileUrl: uploadedDocument?.key ?? null,
            fileName: uploadedDocument?.fileName ?? null,
          },
          select: { id: true },
        });
        submissionId = created.id;
      }

      await transaction.auditLog.create({
        data: {
          actorId: user.id,
          action:
            parsed.data.intent === "submit"
              ? "ASSIGNMENT_SUBMITTED"
              : "ASSIGNMENT_DRAFT_SAVED",
          entityType: "AssignmentSubmission",
          entityId: submissionId,
          metadata: {
            assignmentId: assignment.id,
            studentId: student.id,
            status,
            contentLength: parsed.data.content.length,
            fileName: uploadedDocument?.fileName ?? null,
            fileSize: uploadedDocument?.fileSize ?? null,
          },
        },
      });

      if (parsed.data.intent === "submit") {
        notificationRecipients = await transaction.courseStaff.findMany({
          where: {
            courseOfferingId: assignment.courseOffering.id,
            user: { status: "ACTIVE" },
          },
          select: {
            user: {
              select: { id: true, email: true, firstName: true, lastName: true },
            },
          },
        }).then((staff) => staff.map(({ user: recipient }) => recipient));
        await createWorkspaceNotifications(transaction, notificationRecipients, {
          type: "ASSIGNMENT",
          title: `Assignment submitted: ${assignment.courseOffering.course.code}`,
          message: `${user.firstName} ${user.lastName} submitted "${assignment.title}" for ${assignment.courseOffering.course.title}.`,
        });
      }
    });
    submissionSaved = true;

    let oldFileCleanupFailed = false;
    if (previousFileKey && previousFileKey !== uploadedDocument?.key) {
      try {
        await deletePrivateDocument(previousFileKey);
      } catch (error) {
        oldFileCleanupFailed = true;
        console.error("Could not remove a replaced assignment attachment:", error);
      }
    }

    revalidatePath("/assignments");
    revalidatePath("/");
    if (parsed.data.intent === "submit") {
      await emailWorkspaceNotification(
        notificationRecipients,
        {
          type: "ASSIGNMENT",
          title: `Assignment submitted: ${assignment.courseOffering.course.code}`,
          message: `${user.firstName} ${user.lastName} submitted work for "${assignment.courseOffering.course.title}".`,
        },
        "/assignments",
      );
    }
    return {
      success:
        oldFileCleanupFailed
          ? "Your submission was saved, but the replaced attachment could not be removed. Contact support."
          : parsed.data.intent === "draft"
            ? "Draft saved."
            : isLate
              ? "Late submission recorded."
              : "Assignment submitted.",
    };
  } catch (error) {
    if (uploadedDocument && !submissionSaved) {
      try {
        await deletePrivateDocument(uploadedDocument.key);
      } catch (cleanupError) {
        console.error("Could not clean up an incomplete assignment upload:", cleanupError);
      }
    }
    return actionError(error);
  }
}

export async function gradeAssignmentSubmission(
  _previousState: AssignmentActionState,
  formData: FormData,
): Promise<AssignmentActionState> {
  const parsed = gradeSchema.safeParse({
    submissionId: readString(formData, "submissionId"),
    score: readString(formData, "score"),
    comments: readString(formData, "comments"),
  });

  if (!parsed.success) {
    return { error: validationMessage(parsed.error) };
  }

  try {
    const { user, submission } = await getSubmissionManager(parsed.data.submissionId);
    if (parsed.data.score > submission.assignment.maxScore) {
      throw new AssignmentActionError(
        `Score cannot exceed the maximum of ${submission.assignment.maxScore}.`,
      );
    }

    await prisma.$transaction(async (transaction) => {
      const currentSubmission = await transaction.assignmentSubmission.findUnique({
        where: { id: submission.id },
        select: { status: true, updatedAt: true },
      });

      if (
        !currentSubmission ||
        !["SUBMITTED", "LATE", "GRADED"].includes(currentSubmission.status)
      ) {
        throw new AssignmentActionError(
          "Only submitted work can be graded. Refresh and try again.",
        );
      }

      const feedback = await transaction.submissionFeedback.create({
        data: {
          submissionId: submission.id,
          graderId: user.id,
          score: parsed.data.score,
          comments: parsed.data.comments || null,
        },
        select: { id: true },
      });

      const updated = await transaction.assignmentSubmission.updateMany({
        where: {
          id: submission.id,
          status: currentSubmission.status,
          updatedAt: currentSubmission.updatedAt,
        },
        data: { status: "GRADED" },
      });

      if (updated.count !== 1) {
        throw new AssignmentActionError(
          "This submission changed in another request. Refresh before grading it.",
        );
      }

      await transaction.auditLog.create({
        data: {
          actorId: user.id,
          action: "ASSIGNMENT_GRADED",
          entityType: "AssignmentSubmission",
          entityId: submission.id,
          metadata: {
            feedbackId: feedback.id,
            score: parsed.data.score,
            maxScore: submission.assignment.maxScore,
          },
        },
      });
    });

    revalidatePath("/assignments");
    return { success: "Grade and feedback saved." };
  } catch (error) {
    return actionError(error);
  }
}
