"use server";

import { Prisma } from "../../../generated/prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import { canManagePresentationOffering } from "@/lib/presentation-access";
import { getPresentationParticipantError } from "@/lib/presentation-participants";
import {
  getPresentationGradeError,
  getPresentationResultsPublicationError,
} from "@/lib/presentation-grading";
import { getPresentationRubricError } from "@/lib/presentation-rubric";
import {
  getPresentationScheduleError,
  isPresentationSubmissionOpen,
} from "@/lib/presentation-schedule";
import { prisma } from "@/lib/prisma";
import {
  createWorkspaceNotifications,
  emailWorkspaceNotification,
  type NotificationRecipient,
} from "@/lib/notification-delivery";
import { checkRateLimit, rateLimitMessage } from "@/lib/rate-limit";
import {
  deletePrivateDocument,
  uploadPrivateDocument,
  validateDocumentFile,
} from "@/lib/private-file-storage";

export type PresentationActionState = {
  error?: string;
  success?: string;
};

class PresentationActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PresentationActionError";
  }
}

const uuidSchema = z.string().uuid();
const assessmentSchema = z.object({
  assessmentId: z.union([uuidSchema, z.literal("")]).optional(),
  courseOfferingId: uuidSchema,
  title: z.string().trim().min(2, "Enter a title of at least 2 characters.").max(160),
  instructions: z.string().trim().max(10000).optional(),
  mode: z.enum(["INDIVIDUAL", "GROUP"]),
});
const entrySchema = z.object({
  assessmentId: uuidSchema,
  entryId: z.union([uuidSchema, z.literal("")]).optional(),
  title: z.string().trim().min(2, "Enter an entry title of at least 2 characters.").max(160),
  topic: z.string().trim().max(1000).optional(),
  scheduledAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    .refine((value) => {
      const date = new Date(`${value}:00.000Z`);
      return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 16) === value;
    }, "Enter a valid presentation date and time.")
    .transform((value) => new Date(`${value}:00.000Z`))
    .optional()
    .or(z.literal("").transform(() => undefined)),
  submissionDueAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    .refine((value) => {
      const date = new Date(`${value}:00.000Z`);
      return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 16) === value;
    }, "Enter a valid submission deadline.")
    .transform((value) => new Date(`${value}:00.000Z`))
    .optional()
    .or(z.literal("").transform(() => undefined)),
  durationMinutes: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(240))
    .optional()
    .or(z.literal("").transform(() => undefined)),
  location: z.string().trim().max(200).optional(),
  participantIds: z.array(uuidSchema).max(500),
});
const rubricSchema = z.object({
  assessmentId: uuidSchema,
  criteria: z
    .array(
      z.object({
        title: z.string().trim().min(2, "Each criterion needs a title.").max(120),
        description: z.string().trim().max(1000),
        weight: z
          .string()
          .regex(/^(?:100(?:\.0{1,2})?|(?:\d{1,2})(?:\.\d{1,2})?)$/)
          .transform((value) => Math.round(Number(value) * 100)),
      }),
    )
    .max(20, "A rubric can have at most 20 criteria."),
});
const rescheduleSchema = z.object({
  assessmentId: uuidSchema,
  entryId: uuidSchema,
  scheduledAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    .refine((value) => {
      const date = new Date(`${value}:00.000Z`);
      return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 16) === value;
    }, "Enter a valid presentation date and time.")
    .transform((value) => new Date(`${value}:00.000Z`))
    .optional()
    .or(z.literal("").transform(() => undefined)),
  submissionDueAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    .refine((value) => {
      const date = new Date(`${value}:00.000Z`);
      return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 16) === value;
    }, "Enter a valid submission deadline.")
    .transform((value) => new Date(`${value}:00.000Z`))
    .optional()
    .or(z.literal("").transform(() => undefined)),
  durationMinutes: z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(1).max(240))
    .optional()
    .or(z.literal("").transform(() => undefined)),
  location: z.string().trim().max(200).optional(),
}).superRefine((value, context) => {
  const error = getPresentationScheduleError(value);
  if (error) {
    context.addIssue({ code: "custom", message: error, path: ["submissionDueAt"] });
  }
});
const presentationSubmissionSchema = z.object({
  entryId: uuidSchema,
  content: z.string().trim().max(50000),
  intent: z.enum(["draft", "submit"]),
});
const presentationGradeSchema = z.object({
  assessmentId: uuidSchema,
  entryId: uuidSchema,
  comments: z.string().trim().max(5000),
  criterionScores: z
    .array(
      z.object({
        criterionId: uuidSchema,
        score: z
          .string()
          .regex(/^\d+(?:\.\d{1,2})?$/, "Enter a valid criterion score.")
          .transform((value) => Math.round(Number(value) * 100)),
        comments: z.string().trim().max(1000),
      }),
    )
    .max(20),
});

function readString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function validationMessage(error: z.ZodError) {
  return [...new Set(error.issues.map((issue) => issue.message))].join(" ");
}

function actionError(error: unknown): PresentationActionState {
  if (error instanceof PresentationActionError) {
    return { error: error.message };
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002" || error.code === "P2025") {
      return {
        error: "This assessment changed in another request. Refresh and try again.",
      };
    }
    if (error.code === "P2034") {
      return {
        error: "Another presentation change happened at the same time. Refresh and retry.",
      };
    }
    if (error.code === "P2003") {
      return { error: "The selected course offering is unavailable. Refresh and retry." };
    }
  }
  console.error("Presentation assessment action failed:", error);
  return { error: "We could not save the presentation assessment. Please try again." };
}

export async function savePresentationEntry(
  _previousState: PresentationActionState,
  formData: FormData,
): Promise<PresentationActionState> {
  let participantIds: unknown;
  try {
    participantIds = JSON.parse(readString(formData, "participantIds"));
  } catch {
    return { error: "The selected participants are invalid. Refresh and try again." };
  }

  const parsed = entrySchema.safeParse({
    assessmentId: readString(formData, "assessmentId"),
    entryId: readString(formData, "entryId"),
    title: readString(formData, "title"),
    topic: readString(formData, "topic"),
    scheduledAt: readString(formData, "scheduledAt"),
    submissionDueAt: readString(formData, "submissionDueAt"),
    durationMinutes: readString(formData, "durationMinutes"),
    location: readString(formData, "location"),
    participantIds,
  });
  if (!parsed.success) {
    return { error: validationMessage(parsed.error) };
  }
  const scheduleError = getPresentationScheduleError(parsed.data);
  if (scheduleError) return { error: scheduleError };

  try {
    const actor = await getCurrentUser();
    if (!actor) {
      throw new PresentationActionError("Your session has expired. Sign in again.");
    }
    if (
      !actor.permissions.includes("presentations.manage") &&
      !actor.permissions.includes("presentations.manage.assigned")
    ) {
      throw new PresentationActionError(
        "You do not have permission to manage presentation entries.",
      );
    }

    await prisma.$transaction(
      async (transaction) => {
        const assessment = await transaction.presentationAssessment.findFirst({
          where: {
            id: parsed.data.assessmentId,
            status: "DRAFT",
            courseOffering: {
              course: { isActive: true },
              academicClass: { isActive: true },
            },
          },
          select: {
            id: true,
            mode: true,
            courseOffering: {
              select: {
                id: true,
                classId: true,
                academicYearId: true,
                staff: {
                  where: { userId: actor.id },
                  select: { id: true },
                },
              },
            },
          },
        });
        if (
          !assessment ||
          !canManagePresentationOffering(
            actor.permissions,
            assessment.courseOffering.staff.length > 0,
          )
        ) {
          throw new PresentationActionError(
            "This draft is unavailable or outside your course permissions.",
          );
        }

        const eligibleEnrollments = await transaction.classEnrollment.findMany({
          where: {
            classId: assessment.courseOffering.classId,
            academicYearId: assessment.courseOffering.academicYearId,
            isActive: true,
            student: {
              user: {
                status: "ACTIVE",
                userRoles: { some: { role: { name: "STUDENT" } } },
              },
            },
          },
          select: {
            studentId: true,
            student: {
              select: {
                user: { select: { status: true } },
              },
            },
          },
        });
        const activeEnrolledStudentIds = new Set(
          eligibleEnrollments.map(({ studentId }) => studentId),
        );
        const assignmentConflicts = parsed.data.participantIds.length
          ? await transaction.presentationParticipant.findMany({
              where: {
                studentId: { in: parsed.data.participantIds },
                entry: {
                  assessmentId: assessment.id,
                  ...(parsed.data.entryId
                    ? { id: { not: parsed.data.entryId } }
                    : {}),
                },
              },
              select: { studentId: true },
            })
          : [];
        const participantError = getPresentationParticipantError({
          mode: assessment.mode,
          selectedStudentIds: parsed.data.participantIds,
          activeEnrolledStudentIds,
          assignedToOtherEntries: new Set(
            assignmentConflicts.map(({ studentId }) => studentId),
          ),
        });
        if (participantError) {
          throw new PresentationActionError(participantError);
        }

        let entryId = parsed.data.entryId;
        if (entryId) {
          const existingEntry = await transaction.presentationEntry.findFirst({
            where: {
              id: entryId,
              assessmentId: assessment.id,
              grade: { is: null },
              status: { in: ["PLANNED", "SCHEDULED"] },
            },
            select: { id: true, updatedAt: true },
          });
          if (!existingEntry) {
            throw new PresentationActionError(
              "This entry is unavailable or has already been graded.",
            );
          }
          const updated = await transaction.presentationEntry.updateMany({
            where: {
              id: existingEntry.id,
              assessmentId: assessment.id,
              updatedAt: existingEntry.updatedAt,
            },
            data: {
              title: parsed.data.title,
              topic: parsed.data.topic || null,
              scheduledAt: parsed.data.scheduledAt ?? null,
              submissionDueAt: parsed.data.submissionDueAt ?? null,
              durationMinutes: parsed.data.durationMinutes ?? null,
              location: parsed.data.location || null,
              status: parsed.data.scheduledAt ? "SCHEDULED" : "PLANNED",
            },
          });
          if (updated.count !== 1) {
            throw new PresentationActionError(
              "This entry changed in another request. Refresh and try again.",
            );
          }
        } else {
          const entry = await transaction.presentationEntry.create({
            data: {
              assessmentId: assessment.id,
              title: parsed.data.title,
              topic: parsed.data.topic || null,
              scheduledAt: parsed.data.scheduledAt ?? null,
              submissionDueAt: parsed.data.submissionDueAt ?? null,
              durationMinutes: parsed.data.durationMinutes ?? null,
              location: parsed.data.location || null,
              status: parsed.data.scheduledAt ? "SCHEDULED" : "PLANNED",
            },
            select: { id: true },
          });
          entryId = entry.id;
        }

        if (!entryId) {
          throw new PresentationActionError(
            "The presentation entry could not be saved. Refresh and retry.",
          );
        }
        await transaction.presentationParticipant.deleteMany({
          where: { entryId },
        });
        await transaction.presentationParticipant.createMany({
          data: parsed.data.participantIds.map((studentId) => ({
            entryId,
            studentId,
          })),
        });
        await transaction.auditLog.create({
          data: {
            actorId: actor.id,
            action: parsed.data.entryId
              ? "PRESENTATION_ENTRY_UPDATED"
              : "PRESENTATION_ENTRY_CREATED",
            entityType: "PresentationEntry",
            entityId: entryId,
            metadata: {
              assessmentId: assessment.id,
              courseOfferingId: assessment.courseOffering.id,
              title: parsed.data.title,
              participantStudentIds: parsed.data.participantIds,
              scheduledAt: parsed.data.scheduledAt?.toISOString() ?? null,
              submissionDueAt: parsed.data.submissionDueAt?.toISOString() ?? null,
            },
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    revalidatePath("/presentations");
    revalidatePath(`/presentations/${parsed.data.assessmentId}`);
    revalidatePath("/");
    return {
      success: parsed.data.entryId
        ? "Presentation entry and participant assignment saved."
        : "Presentation entry created and participants assigned.",
    };
  } catch (error) {
    return actionError(error);
  }
}

export async function savePresentationSubmission(
  _previousState: PresentationActionState,
  formData: FormData,
): Promise<PresentationActionState> {
  const parsed = presentationSubmissionSchema.safeParse({
    entryId: readString(formData, "entryId"),
    content: readString(formData, "content"),
    intent: readString(formData, "intent"),
  });
  if (!parsed.success) {
    return { error: validationMessage(parsed.error) };
  }

  let uploadedDocument: Awaited<ReturnType<typeof uploadPrivateDocument>> | null =
    null;
  let submissionSaved = false;
  try {
    const actor = await getCurrentUser();
    if (!actor) {
      throw new PresentationActionError("Your session has expired. Sign in again.");
    }
    if (!actor.permissions.includes("presentations.submit.own")) {
      throw new PresentationActionError(
        "You do not have permission to submit presentation materials.",
      );
    }

    const limit = await checkRateLimit("presentation-submission", actor.id, {
      limit: 20,
      windowSeconds: 10 * 60,
    });
    if (!limit.allowed) {
      throw new PresentationActionError(rateLimitMessage(limit.retryAfterSeconds));
    }

    let file: File | null = null;
    let contentType: string | null = null;
    try {
      const validatedFile = await validateDocumentFile(formData.get("file"));
      file = validatedFile?.file ?? null;
      contentType = validatedFile?.contentType ?? null;
    } catch (error) {
      throw new PresentationActionError(
        error instanceof Error ? error.message : "The selected file is invalid.",
      );
    }

    const student = await prisma.student.findFirst({
      where: {
        userId: actor.id,
        user: {
          status: "ACTIVE",
          userRoles: { some: { role: { name: "STUDENT" } } },
        },
      },
      select: { id: true },
    });
    if (!student) {
      throw new PresentationActionError(
        "Your account does not have an active student profile.",
      );
    }

    const entry = await prisma.presentationEntry.findFirst({
      where: {
        id: parsed.data.entryId,
        status: { in: ["PLANNED", "SCHEDULED"] },
        assessment: {
          status: "PUBLISHED",
          courseOffering: {
            course: { isActive: true },
            academicClass: { isActive: true },
          },
        },
        participants: { some: { studentId: student.id } },
      },
      select: {
        id: true,
        assessmentId: true,
        fileUrl: true,
        submissionDueAt: true,
        assessment: {
          select: {
            courseOffering: {
              select: { classId: true, academicYearId: true },
            },
          },
        },
      },
    });
    if (!entry) {
      throw new PresentationActionError(
        "This presentation entry is unavailable or you are not assigned to it.",
      );
    }
    const enrollment = await prisma.classEnrollment.findFirst({
      where: {
        studentId: student.id,
        classId: entry.assessment.courseOffering.classId,
        academicYearId: entry.assessment.courseOffering.academicYearId,
        isActive: true,
      },
      select: { id: true },
    });
    if (!enrollment) {
      throw new PresentationActionError(
        "You must be actively enrolled in this course to submit presentation materials.",
      );
    }
    if (!parsed.data.content && !file && !entry.fileUrl) {
      throw new PresentationActionError(
        "Write supporting text or attach a document before saving.",
      );
    }

    if (file && contentType) {
      try {
        uploadedDocument = await uploadPrivateDocument(
          `submissions/${entry.assessmentId}/${entry.id}`,
          file,
          contentType,
        );
      } catch (error) {
        throw new PresentationActionError(
          error instanceof Error ? error.message : "The document upload failed.",
        );
      }
    }

    let previousFileKey: string | null = null;
    const now = new Date();
    await prisma.$transaction(
      async (transaction) => {
        const currentEntry = await transaction.presentationEntry.findFirst({
          where: {
            id: entry.id,
            status: { in: ["PLANNED", "SCHEDULED"] },
            assessment: {
              status: "PUBLISHED",
              courseOffering: {
                course: { isActive: true },
                academicClass: { isActive: true },
              },
            },
            participants: { some: { studentId: student.id } },
          },
          select: {
            id: true,
            status: true,
            updatedAt: true,
            fileUrl: true,
            submissionDueAt: true,
            assessment: {
              select: {
                id: true,
                courseOffering: {
                  select: { id: true, classId: true, academicYearId: true },
                },
              },
            },
          },
        });
        if (!currentEntry) {
          throw new PresentationActionError(
            "This presentation entry is no longer accepting submissions.",
          );
        }
        if (!isPresentationSubmissionOpen(currentEntry.submissionDueAt, now)) {
          throw new PresentationActionError(
            "The submission deadline has passed. Contact your course staff if you need help.",
          );
        }
        const activeEnrollment = await transaction.classEnrollment.findFirst({
          where: {
            studentId: student.id,
            classId: currentEntry.assessment.courseOffering.classId,
            academicYearId: currentEntry.assessment.courseOffering.academicYearId,
            isActive: true,
          },
          select: { id: true },
        });
        if (!activeEnrollment) {
          throw new PresentationActionError(
            "You must be actively enrolled in this course to submit presentation materials.",
          );
        }
        if (!parsed.data.content && !uploadedDocument && !currentEntry.fileUrl) {
          throw new PresentationActionError(
            "Write supporting text or attach a document before saving.",
          );
        }

        const updated = await transaction.presentationEntry.updateMany({
          where: {
            id: currentEntry.id,
            assessmentId: currentEntry.assessment.id,
            status: currentEntry.status,
            updatedAt: currentEntry.updatedAt,
          },
          data: {
            submissionText: parsed.data.content || null,
            ...(uploadedDocument
              ? {
                  fileUrl: uploadedDocument.key,
                  fileName: uploadedDocument.fileName,
                }
              : {}),
            status: parsed.data.intent === "submit" ? "SUBMITTED" : currentEntry.status,
            submittedAt: parsed.data.intent === "submit" ? now : null,
          },
        });
        if (updated.count !== 1) {
          throw new PresentationActionError(
            "This group submission changed in another request. Refresh before updating it.",
          );
        }
        if (uploadedDocument && currentEntry.fileUrl) {
          previousFileKey = currentEntry.fileUrl;
        }
        await transaction.auditLog.create({
          data: {
            actorId: actor.id,
            action:
              parsed.data.intent === "submit"
                ? "PRESENTATION_SUBMISSION_SUBMITTED"
                : "PRESENTATION_SUBMISSION_DRAFT_SAVED",
            entityType: "PresentationEntry",
            entityId: currentEntry.id,
            metadata: {
              assessmentId: currentEntry.assessment.id,
              courseOfferingId: currentEntry.assessment.courseOffering.id,
              studentId: student.id,
              status:
                parsed.data.intent === "submit" ? "SUBMITTED" : currentEntry.status,
              contentLength: parsed.data.content.length,
              fileName: uploadedDocument?.fileName ?? null,
              fileSize: uploadedDocument?.fileSize ?? null,
            },
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    submissionSaved = true;

    let oldFileCleanupFailed = false;
    if (previousFileKey && previousFileKey !== uploadedDocument?.key) {
      try {
        await deletePrivateDocument(previousFileKey);
      } catch (error) {
        oldFileCleanupFailed = true;
        console.error("Could not remove a replaced presentation attachment:", error);
      }
    }

    revalidatePath("/presentations");
    revalidatePath(`/presentations/${entry.assessmentId}`);
    revalidatePath("/");
    return {
      success: oldFileCleanupFailed
        ? "Your submission was saved, but the replaced attachment could not be removed. Contact support."
        : parsed.data.intent === "submit"
          ? "Presentation materials submitted. Your group submission is now locked."
          : "Presentation submission draft saved.",
    };
  } catch (error) {
    if (uploadedDocument && !submissionSaved) {
      try {
        await deletePrivateDocument(uploadedDocument.key);
      } catch (cleanupError) {
        console.error("Could not clean up an incomplete presentation upload:", cleanupError);
      }
    }
    return actionError(error);
  }
}

export async function publishPresentationAssessment(
  _previousState: PresentationActionState,
  formData: FormData,
): Promise<PresentationActionState> {
  const parsedId = uuidSchema.safeParse(readString(formData, "assessmentId"));
  if (!parsedId.success) {
    return { error: "Choose a valid presentation assessment." };
  }

  try {
    const actor = await getCurrentUser();
    if (!actor) {
      throw new PresentationActionError("Your session has expired. Sign in again.");
    }
    if (
      !actor.permissions.includes("presentations.manage") &&
      !actor.permissions.includes("presentations.manage.assigned")
    ) {
      throw new PresentationActionError(
        "You do not have permission to publish presentation assessments.",
      );
    }

    const publication = await prisma.$transaction(
      async (transaction) => {
        const assessment = await transaction.presentationAssessment.findFirst({
          where: {
            id: parsedId.data,
            status: "DRAFT",
            courseOffering: {
              course: { isActive: true },
              academicClass: { isActive: true },
            },
          },
          select: {
            id: true,
            title: true,
            mode: true,
            updatedAt: true,
            courseOffering: {
              select: {
                id: true,
                classId: true,
                academicYearId: true,
                course: { select: { code: true, title: true } },
                staff: {
                  where: { userId: actor.id },
                  select: { id: true },
                },
              },
            },
          },
        });
        if (
          !assessment ||
          !canManagePresentationOffering(
            actor.permissions,
            assessment.courseOffering.staff.length > 0,
          )
        ) {
          throw new PresentationActionError(
            "This draft is unavailable or outside your course permissions.",
          );
        }

        const [entries, rubricCriteria, enrollments] = await Promise.all([
          transaction.presentationEntry.findMany({
            where: { assessmentId: assessment.id },
            select: {
              id: true,
              title: true,
              submissionDueAt: true,
              participants: { select: { studentId: true } },
            },
            orderBy: { createdAt: "asc" },
          }),
          transaction.presentationRubricCriterion.findMany({
            where: { assessmentId: assessment.id },
            select: { weight: true },
          }),
          transaction.classEnrollment.findMany({
            where: {
              classId: assessment.courseOffering.classId,
              academicYearId: assessment.courseOffering.academicYearId,
              isActive: true,
              student: {
                user: {
                  status: "ACTIVE",
                  userRoles: { some: { role: { name: "STUDENT" } } },
                },
              },
            },
            select: { studentId: true },
          }),
        ]);
        if (!entries.length) {
          throw new PresentationActionError(
            "Add at least one presentation entry before publishing.",
          );
        }
        const rubricError = getPresentationRubricError(
          rubricCriteria.map(({ weight }) => Math.round(weight * 100)),
        );
        if (rubricError) {
          throw new PresentationActionError(
            `Complete the rubric before publishing. ${rubricError}`,
          );
        }

        const activeEnrolledStudentIds = new Set(
          enrollments.map(({ studentId }) => studentId),
        );
        const assignedStudentIds = new Set<string>();
        for (const entry of entries) {
          const participantIds = entry.participants.map(({ studentId }) => studentId);
          const participantError = getPresentationParticipantError({
            mode: assessment.mode,
            selectedStudentIds: participantIds,
            activeEnrolledStudentIds,
            assignedToOtherEntries: assignedStudentIds,
          });
          if (participantError) {
            throw new PresentationActionError(
              `Entry "${entry.title}": ${participantError}`,
            );
          }
          participantIds.forEach((studentId) => assignedStudentIds.add(studentId));
        }

        const published = await transaction.presentationAssessment.updateMany({
          where: {
            id: assessment.id,
            status: "DRAFT",
            updatedAt: assessment.updatedAt,
          },
          data: { status: "PUBLISHED" },
        });
        if (published.count !== 1) {
          throw new PresentationActionError(
            "This assessment changed in another request. Refresh and retry.",
          );
        }
        const participants = await transaction.presentationParticipant.findMany({
          where: {
            entry: { assessmentId: assessment.id },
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
                  select: {
                    id: true,
                    email: true,
                    firstName: true,
                    lastName: true,
                  },
                },
              },
            },
          },
        });
        const recipients = [
          ...new Map(
            participants.map(({ student }) => [student.user.id, student.user]),
          ).values(),
        ];
        const publishedAssessment = {
          title: assessment.title,
          courseCode: assessment.courseOffering.course.code,
          courseTitle: assessment.courseOffering.course.title,
        };
        await createWorkspaceNotifications(transaction, recipients, {
          type: "PRESENTATION",
          title: `New presentation assessment: ${publishedAssessment.courseCode}`,
          message: `"${publishedAssessment.title}" has been published. View your assigned presentation details.`,
        });
        const deadlineEntries = entries.filter(
          (entry) => entry.submissionDueAt && entry.submissionDueAt > new Date(),
        );
        const deadlineParticipants = deadlineEntries.length
          ? await transaction.presentationParticipant.findMany({
              where: {
                entryId: { in: deadlineEntries.map(({ id }) => id) },
                student: {
                  user: {
                    status: "ACTIVE",
                    userRoles: { some: { role: { name: "STUDENT" } } },
                  },
                },
              },
              select: {
                entryId: true,
                student: {
                  select: {
                    user: {
                      select: {
                        id: true,
                        email: true,
                        firstName: true,
                        lastName: true,
                      },
                    },
                  },
                },
              },
            })
          : [];
        const deadlineNotices = deadlineEntries.map((entry) => {
          const entryRecipients = deadlineParticipants
            .filter(({ entryId }) => entryId === entry.id)
            .map(({ student }) => student.user);
          const deadline = entry.submissionDueAt?.toLocaleString("en-GH", {
            dateStyle: "medium",
            timeStyle: "short",
            timeZone: "Africa/Accra",
          });
          const notification = {
            type: "PRESENTATION" as const,
            title: "Presentation submission deadline",
            message: `Supporting materials for "${entry.title}" are due ${deadline} Ghana time.`,
          };
          return { recipients: entryRecipients, notification };
        });
        for (const notice of deadlineNotices) {
          await createWorkspaceNotifications(
            transaction,
            notice.recipients,
            notice.notification,
          );
        }
        await transaction.auditLog.create({
          data: {
            actorId: actor.id,
            action: "PRESENTATION_ASSESSMENT_PUBLISHED",
            entityType: "PresentationAssessment",
            entityId: assessment.id,
            metadata: {
              courseOfferingId: assessment.courseOffering.id,
              entryCount: entries.length,
              participantCount: assignedStudentIds.size,
              notificationRecipientCount: recipients.length,
              entriesWithDeadlines: deadlineNotices.length,
            },
          },
        });
        return { recipients, publishedAssessment, deadlineNotices };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    await emailWorkspaceNotification(
      publication.recipients,
      {
        type: "PRESENTATION",
        title: `New presentation assessment: ${publication.publishedAssessment.courseCode}`,
        message: `"${publication.publishedAssessment.title}" has been published for ${publication.publishedAssessment.courseTitle}. View your assigned presentation details.`,
      },
      "/presentations",
    );
    for (const notice of publication.deadlineNotices) {
      await emailWorkspaceNotification(
        notice.recipients,
        notice.notification,
        "/presentations",
      );
    }
    revalidatePath("/presentations");
    revalidatePath(`/presentations/${parsedId.data}`);
    revalidatePath("/notifications");
    revalidatePath("/");
    return { success: "Presentation assessment published to its assigned students." };
  } catch (error) {
    return actionError(error);
  }
}

export async function savePresentationGrade(
  _previousState: PresentationActionState,
  formData: FormData,
): Promise<PresentationActionState> {
  let criterionScores: unknown;
  try {
    criterionScores = JSON.parse(readString(formData, "criterionScores"));
  } catch {
    return { error: "The criterion scores are invalid. Refresh and try again." };
  }
  const parsed = presentationGradeSchema.safeParse({
    assessmentId: readString(formData, "assessmentId"),
    entryId: readString(formData, "entryId"),
    comments: readString(formData, "comments"),
    criterionScores,
  });
  if (!parsed.success) {
    return { error: validationMessage(parsed.error) };
  }

  try {
    const actor = await getCurrentUser();
    if (!actor) {
      throw new PresentationActionError("Your session has expired. Sign in again.");
    }
    const canManageAll = actor.permissions.includes("presentations.manage");
    if (
      !canManageAll &&
      !actor.permissions.includes("presentations.grade.assigned")
    ) {
      throw new PresentationActionError(
        "You do not have permission to grade presentation entries.",
      );
    }

    await prisma.$transaction(
      async (transaction) => {
        const assessment = await transaction.presentationAssessment.findFirst({
          where: {
            id: parsed.data.assessmentId,
            status: { in: ["PUBLISHED", "CLOSED"] },
            resultsPublishedAt: null,
            ...(canManageAll
              ? {}
              : { courseOffering: { staff: { some: { userId: actor.id } } } }),
          },
          select: {
            id: true,
            courseOffering: { select: { id: true } },
            rubricCriteria: {
              select: { id: true, weight: true },
              orderBy: { position: "asc" },
            },
          },
        });
        if (!assessment) {
          throw new PresentationActionError(
            "This assessment is unavailable for grading or results have already been published.",
          );
        }

        const entry = await transaction.presentationEntry.findFirst({
          where: {
            id: parsed.data.entryId,
            assessmentId: assessment.id,
          },
          select: {
            id: true,
            status: true,
            updatedAt: true,
            _count: { select: { participants: true } },
          },
        });
        if (!entry) {
          throw new PresentationActionError(
            "This presentation entry is not part of the selected assessment.",
          );
        }
        if (entry._count.participants === 0) {
          throw new PresentationActionError(
            "Assign at least one student to this entry before grading it.",
          );
        }

        const gradeValidation = getPresentationGradeError({
          criteria: assessment.rubricCriteria,
          scores: parsed.data.criterionScores.map(
            ({ criterionId, score }) => ({
              criterionId,
              scoreHundredths: score,
            }),
          ),
        });
        if (!gradeValidation.valid) {
          throw new PresentationActionError(gradeValidation.error);
        }

        const now = new Date();
        const currentGrade = await transaction.presentationGrade.findUnique({
          where: { entryId: entry.id },
          select: { id: true, updatedAt: true },
        });
        let gradeId: string;
        if (currentGrade) {
          const updated = await transaction.presentationGrade.updateMany({
            where: {
              id: currentGrade.id,
              updatedAt: currentGrade.updatedAt,
            },
            data: {
              score: gradeValidation.totalScore,
              comments: parsed.data.comments || null,
              gradedById: actor.id,
              gradedAt: now,
            },
          });
          if (updated.count !== 1) {
            throw new PresentationActionError(
              "This grade changed in another request. Refresh and try again.",
            );
          }
          gradeId = currentGrade.id;
          await transaction.presentationCriterionScore.deleteMany({
            where: { gradeId },
          });
        } else {
          const grade = await transaction.presentationGrade.create({
            data: {
              entryId: entry.id,
              gradedById: actor.id,
              score: gradeValidation.totalScore,
              comments: parsed.data.comments || null,
              gradedAt: now,
            },
            select: { id: true },
          });
          gradeId = grade.id;
        }

        await transaction.presentationCriterionScore.createMany({
          data: parsed.data.criterionScores.map((criterionScore) => ({
            gradeId,
            criterionId: criterionScore.criterionId,
            score: criterionScore.score / 100,
            comments: criterionScore.comments || null,
          })),
        });
        const updatedEntry = await transaction.presentationEntry.updateMany({
          where: {
            id: entry.id,
            assessmentId: assessment.id,
            status: entry.status,
            updatedAt: entry.updatedAt,
          },
          data: { status: "GRADED" },
        });
        if (updatedEntry.count !== 1) {
          throw new PresentationActionError(
            "This presentation entry changed in another request. Refresh and retry.",
          );
        }

        await transaction.auditLog.create({
          data: {
            actorId: actor.id,
            action: currentGrade
              ? "PRESENTATION_GRADE_UPDATED"
              : "PRESENTATION_GRADE_CREATED",
            entityType: "PresentationGrade",
            entityId: gradeId,
            metadata: {
              assessmentId: assessment.id,
              courseOfferingId: assessment.courseOffering.id,
              entryId: entry.id,
              totalScore: gradeValidation.totalScore,
              criterionScores: parsed.data.criterionScores.map(
                ({ criterionId, score }) => ({
                  criterionId,
                  score: score / 100,
                }),
              ),
            },
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    revalidatePath("/presentations");
    revalidatePath(`/presentations/${parsed.data.assessmentId}`);
    revalidatePath("/");
    return { success: "Presentation grade saved. Results remain unpublished." };
  } catch (error) {
    return actionError(error);
  }
}

export async function publishPresentationResults(
  _previousState: PresentationActionState,
  formData: FormData,
): Promise<PresentationActionState> {
  const parsedId = uuidSchema.safeParse(readString(formData, "assessmentId"));
  if (!parsedId.success) {
    return { error: "Choose a valid presentation assessment." };
  }

  try {
    const actor = await getCurrentUser();
    if (!actor) {
      throw new PresentationActionError("Your session has expired. Sign in again.");
    }
    const canManageAll = actor.permissions.includes("presentations.manage");
    if (
      !canManageAll &&
      !actor.permissions.includes("presentations.grade.assigned")
    ) {
      throw new PresentationActionError(
        "You do not have permission to publish presentation results.",
      );
    }

    let recipients: NotificationRecipient[] = [];
    await prisma.$transaction(
      async (transaction) => {
        const assessment = await transaction.presentationAssessment.findFirst({
          where: {
            id: parsedId.data,
            status: { in: ["PUBLISHED", "CLOSED"] },
            resultsPublishedAt: null,
            ...(canManageAll
              ? {}
              : { courseOffering: { staff: { some: { userId: actor.id } } } }),
          },
          select: {
            id: true,
            title: true,
            updatedAt: true,
            courseOffering: {
              select: {
                id: true,
                course: { select: { code: true, title: true } },
              },
            },
          },
        });
        if (!assessment) {
          throw new PresentationActionError(
            "This assessment is unavailable for result publication.",
          );
        }

        const [entries, criteria] = await Promise.all([
          transaction.presentationEntry.findMany({
            where: { assessmentId: assessment.id },
            select: {
              title: true,
              grade: {
                select: {
                  score: true,
                  criterionScores: {
                    select: { criterionId: true, score: true },
                  },
                },
              },
            },
          }),
          transaction.presentationRubricCriterion.findMany({
            where: { assessmentId: assessment.id },
            select: { id: true, weight: true },
          }),
        ]);
        const publicationError = getPresentationResultsPublicationError({
          criteria,
          entries,
        });
        if (publicationError) {
          throw new PresentationActionError(publicationError);
        }

        const publishedAt = new Date();
        const published = await transaction.presentationAssessment.updateMany({
          where: {
            id: assessment.id,
            status: { in: ["PUBLISHED", "CLOSED"] },
            resultsPublishedAt: null,
            updatedAt: assessment.updatedAt,
          },
          data: { resultsPublishedAt: publishedAt },
        });
        if (published.count !== 1) {
          throw new PresentationActionError(
            "Results changed in another request. Refresh and retry.",
          );
        }

        const participants = await transaction.presentationParticipant.findMany({
          where: {
            entry: { assessmentId: assessment.id },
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
                  select: {
                    id: true,
                    email: true,
                    firstName: true,
                    lastName: true,
                  },
                },
              },
            },
          },
        });
        recipients = [
          ...new Map(
            participants.map(({ student }) => [
              student.user.id,
              student.user,
            ]),
          ).values(),
        ];
        await createWorkspaceNotifications(transaction, recipients, {
          type: "PRESENTATION",
          title: `Presentation results published: ${assessment.courseOffering.course.code}`,
          message: `Results are available for "${assessment.title}" in ${assessment.courseOffering.course.title}.`,
        });
        await transaction.auditLog.create({
          data: {
            actorId: actor.id,
            action: "PRESENTATION_RESULTS_PUBLISHED",
            entityType: "PresentationAssessment",
            entityId: assessment.id,
            metadata: {
              courseOfferingId: assessment.courseOffering.id,
              entryCount: entries.length,
              recipientCount: recipients.length,
            },
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    await emailWorkspaceNotification(
      recipients,
      {
        type: "PRESENTATION",
        title: "Presentation results are available",
        message: "Your presentation assessment results have been published.",
      },
      "/presentations",
    );
    revalidatePath("/presentations");
    revalidatePath(`/presentations/${parsedId.data}`);
    revalidatePath("/notifications");
    revalidatePath("/");
    return {
      success: "Presentation results published and assigned students notified.",
    };
  } catch (error) {
    return actionError(error);
  }
}

export async function reschedulePresentationEntry(
  _previousState: PresentationActionState,
  formData: FormData,
): Promise<PresentationActionState> {
  const parsed = rescheduleSchema.safeParse({
    assessmentId: readString(formData, "assessmentId"),
    entryId: readString(formData, "entryId"),
    scheduledAt: readString(formData, "scheduledAt"),
    submissionDueAt: readString(formData, "submissionDueAt"),
    durationMinutes: readString(formData, "durationMinutes"),
    location: readString(formData, "location"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the updated schedule." };
  }
  const scheduleError = getPresentationScheduleError(parsed.data);
  if (scheduleError) return { error: scheduleError };
  const now = new Date();
  if (parsed.data.scheduledAt && parsed.data.scheduledAt <= now) {
    return { error: "Choose a future presentation date and time." };
  }
  if (parsed.data.submissionDueAt && parsed.data.submissionDueAt <= now) {
    return { error: "Choose a future submission deadline." };
  }

  try {
    const actor = await getCurrentUser();
    if (
      !actor ||
      (!actor.permissions.includes("presentations.manage") &&
        !actor.permissions.includes("presentations.manage.assigned"))
    ) {
      throw new PresentationActionError(
        "You do not have permission to change presentation schedules.",
      );
    }

    const changed = await prisma.$transaction(
      async (transaction) => {
        const entry = await transaction.presentationEntry.findFirst({
          where: {
            id: parsed.data.entryId,
            assessmentId: parsed.data.assessmentId,
            status: { in: ["PLANNED", "SCHEDULED"] },
            submittedAt: null,
            grade: { is: null },
            assessment: {
              status: "PUBLISHED",
              resultsPublishedAt: null,
              courseOffering: {
                course: { isActive: true },
                academicClass: { isActive: true },
                ...(actor.permissions.includes("presentations.manage")
                  ? {}
                  : { staff: { some: { userId: actor.id } } }),
              },
            },
          },
          select: {
            id: true,
            title: true,
            updatedAt: true,
            scheduledAt: true,
            submissionDueAt: true,
            assessment: {
              select: {
                id: true,
                title: true,
                courseOffering: {
                  select: {
                    id: true,
                    course: { select: { code: true } },
                  },
                },
              },
            },
          },
        });
        if (!entry) {
          throw new PresentationActionError(
            "This presentation can no longer be rescheduled or is outside your course permissions.",
          );
        }
        const recipients = await transaction.presentationParticipant.findMany({
          where: {
            entryId: entry.id,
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
                  select: {
                    id: true,
                    email: true,
                    firstName: true,
                    lastName: true,
                  },
                },
              },
            },
          },
        }).then((items) => items.map(({ student }) => student.user));
        const update = await transaction.presentationEntry.updateMany({
          where: {
            id: entry.id,
            updatedAt: entry.updatedAt,
            status: { in: ["PLANNED", "SCHEDULED"] },
            submittedAt: null,
            grade: { is: null },
          },
          data: {
            scheduledAt: parsed.data.scheduledAt ?? null,
            submissionDueAt: parsed.data.submissionDueAt ?? null,
            durationMinutes: parsed.data.durationMinutes ?? null,
            location: parsed.data.location || null,
            status: parsed.data.scheduledAt ? "SCHEDULED" : "PLANNED",
          },
        });
        if (update.count !== 1) {
          throw new PresentationActionError(
            "This entry changed in another request. Refresh and retry.",
          );
        }
        const dateLabel = parsed.data.scheduledAt
          ? parsed.data.scheduledAt.toLocaleString("en-GH", {
              dateStyle: "medium",
              timeStyle: "short",
              timeZone: "Africa/Accra",
            })
          : "not yet scheduled";
        const deadlineLabel = parsed.data.submissionDueAt
          ? parsed.data.submissionDueAt.toLocaleString("en-GH", {
              dateStyle: "medium",
              timeStyle: "short",
              timeZone: "Africa/Accra",
            })
          : "no supporting-material deadline";
        const notification = {
          type: "PRESENTATION" as const,
          title: `Presentation schedule changed: ${entry.assessment.courseOffering.course.code}`,
          message: `"${entry.title}" is scheduled for ${dateLabel} Ghana time; ${deadlineLabel}${parsed.data.location ? ` at ${parsed.data.location}` : ""}.`,
        };
        await createWorkspaceNotifications(transaction, recipients, notification);
        await transaction.auditLog.create({
          data: {
            actorId: actor.id,
            action: "PRESENTATION_ENTRY_RESCHEDULED",
            entityType: "PresentationEntry",
            entityId: entry.id,
            metadata: {
              assessmentId: entry.assessment.id,
              courseOfferingId: entry.assessment.courseOffering.id,
              previousScheduledAt: entry.scheduledAt?.toISOString() ?? null,
              scheduledAt: parsed.data.scheduledAt?.toISOString() ?? null,
              previousSubmissionDueAt: entry.submissionDueAt?.toISOString() ?? null,
              submissionDueAt: parsed.data.submissionDueAt?.toISOString() ?? null,
              notificationRecipientCount: recipients.length,
            },
          },
        });
        return { recipients, notification };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    await emailWorkspaceNotification(changed.recipients, changed.notification, "/presentations");
    revalidatePath("/presentations");
    revalidatePath(`/presentations/${parsed.data.assessmentId}`);
    revalidatePath("/calendar");
    revalidatePath("/calendar/export");
    revalidatePath("/");
    revalidatePath("/notifications");
    return { success: "Presentation schedule updated and assigned students notified." };
  } catch (error) {
    return actionError(error);
  }
}

export async function savePresentationRubric(
  _previousState: PresentationActionState,
  formData: FormData,
): Promise<PresentationActionState> {
  let criteria: unknown;
  try {
    criteria = JSON.parse(readString(formData, "criteria"));
  } catch {
    return { error: "The rubric criteria are invalid. Refresh and try again." };
  }

  const parsed = rubricSchema.safeParse({
    assessmentId: readString(formData, "assessmentId"),
    criteria,
  });
  if (!parsed.success) {
    return { error: validationMessage(parsed.error) };
  }
  const rubricError = getPresentationRubricError(
    parsed.data.criteria.map(({ weight }) => weight),
  );
  if (rubricError) return { error: rubricError };

  try {
    const actor = await getCurrentUser();
    if (!actor) {
      throw new PresentationActionError("Your session has expired. Sign in again.");
    }
    if (
      !actor.permissions.includes("presentations.manage") &&
      !actor.permissions.includes("presentations.manage.assigned")
    ) {
      throw new PresentationActionError(
        "You do not have permission to manage presentation rubrics.",
      );
    }

    await prisma.$transaction(
      async (transaction) => {
        const assessment = await transaction.presentationAssessment.findFirst({
          where: {
            id: parsed.data.assessmentId,
            status: "DRAFT",
            courseOffering: {
              course: { isActive: true },
              academicClass: { isActive: true },
            },
          },
          select: {
            id: true,
            courseOffering: {
              select: {
                id: true,
                staff: {
                  where: { userId: actor.id },
                  select: { id: true },
                },
              },
            },
          },
        });
        if (
          !assessment ||
          !canManagePresentationOffering(
            actor.permissions,
            assessment.courseOffering.staff.length > 0,
          )
        ) {
          throw new PresentationActionError(
            "This draft is unavailable or outside your course permissions.",
          );
        }

        const existingGrades = await transaction.presentationGrade.count({
          where: { entry: { assessmentId: assessment.id } },
        });
        if (existingGrades > 0) {
          throw new PresentationActionError(
            "This rubric cannot be changed after grading has started.",
          );
        }

        await transaction.presentationRubricCriterion.deleteMany({
          where: { assessmentId: assessment.id },
        });
        await transaction.presentationRubricCriterion.createMany({
          data: parsed.data.criteria.map((criterion, position) => ({
            assessmentId: assessment.id,
            title: criterion.title,
            description: criterion.description || null,
            weight: criterion.weight / 100,
            position,
          })),
        });
        await transaction.auditLog.create({
          data: {
            actorId: actor.id,
            action: "PRESENTATION_RUBRIC_UPDATED",
            entityType: "PresentationAssessment",
            entityId: assessment.id,
            metadata: {
              courseOfferingId: assessment.courseOffering.id,
              criteria: parsed.data.criteria.map(
                ({ title, weight }, position) => ({
                  title,
                  weight: weight / 100,
                  position,
                }),
              ),
            },
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    revalidatePath("/presentations");
    revalidatePath(`/presentations/${parsed.data.assessmentId}`);
    revalidatePath("/");
    return { success: "Presentation rubric saved." };
  } catch (error) {
    return actionError(error);
  }
}

export async function savePresentationAssessment(
  _previousState: PresentationActionState,
  formData: FormData,
): Promise<PresentationActionState> {
  const parsed = assessmentSchema.safeParse({
    assessmentId: readString(formData, "assessmentId"),
    courseOfferingId: readString(formData, "courseOfferingId"),
    title: readString(formData, "title"),
    instructions: readString(formData, "instructions"),
    mode: readString(formData, "mode"),
  });
  if (!parsed.success) {
    return { error: validationMessage(parsed.error) };
  }

  try {
    const actor = await getCurrentUser();
    if (!actor) {
      throw new PresentationActionError("Your session has expired. Sign in again.");
    }
    if (
      !actor.permissions.includes("presentations.manage") &&
      !actor.permissions.includes("presentations.manage.assigned")
    ) {
      throw new PresentationActionError(
        "You do not have permission to manage presentation assessments.",
      );
    }

    await prisma.$transaction(async (transaction) => {
      const offering = await transaction.courseOffering.findFirst({
        where: {
          id: parsed.data.courseOfferingId,
          course: { isActive: true },
          academicClass: { isActive: true },
        },
        select: {
          id: true,
          staff: {
            where: { userId: actor.id },
            select: { id: true },
          },
        },
      });
      if (
        !offering ||
        !canManagePresentationOffering(actor.permissions, offering.staff.length > 0)
      ) {
        throw new PresentationActionError(
          "Choose an active course offering you are authorised to manage.",
        );
      }

      const instructions = parsed.data.instructions?.trim() || null;
      if (parsed.data.assessmentId) {
        const existing = await transaction.presentationAssessment.findFirst({
          where: {
            id: parsed.data.assessmentId,
            status: "DRAFT",
          },
          select: {
            id: true,
            courseOfferingId: true,
            mode: true,
            updatedAt: true,
            _count: { select: { entries: true } },
          },
        });
        if (
          !existing ||
          existing.courseOfferingId !== parsed.data.courseOfferingId
        ) {
          throw new PresentationActionError(
            "This draft is unavailable or has already been published.",
          );
        }
        if (existing.mode !== parsed.data.mode && existing._count.entries > 0) {
          throw new PresentationActionError(
            "The presentation format cannot be changed after entries have been created.",
          );
        }

        const updated = await transaction.presentationAssessment.updateMany({
          where: {
            id: existing.id,
            courseOfferingId: offering.id,
            status: "DRAFT",
            updatedAt: existing.updatedAt,
          },
          data: {
            title: parsed.data.title,
            instructions,
            mode: parsed.data.mode,
          },
        });
        if (updated.count !== 1) {
          throw new PresentationActionError(
            "This draft changed in another request. Refresh and try again.",
          );
        }
        await transaction.auditLog.create({
          data: {
            actorId: actor.id,
            action: "PRESENTATION_ASSESSMENT_DRAFT_UPDATED",
            entityType: "PresentationAssessment",
            entityId: existing.id,
            metadata: {
              courseOfferingId: offering.id,
              title: parsed.data.title,
              mode: parsed.data.mode,
            },
          },
        });
        return;
      }

      const assessment = await transaction.presentationAssessment.create({
        data: {
          courseOfferingId: offering.id,
          createdById: actor.id,
          title: parsed.data.title,
          instructions,
          mode: parsed.data.mode,
          status: "DRAFT",
        },
        select: { id: true },
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "PRESENTATION_ASSESSMENT_DRAFT_CREATED",
          entityType: "PresentationAssessment",
          entityId: assessment.id,
          metadata: {
            courseOfferingId: offering.id,
            title: parsed.data.title,
            mode: parsed.data.mode,
          },
        },
      });
    });

    revalidatePath("/presentations");
    revalidatePath("/");
    return {
      success: parsed.data.assessmentId
        ? "Presentation assessment draft updated."
        : "Presentation assessment draft saved.",
    };
  } catch (error) {
    return actionError(error);
  }
}
