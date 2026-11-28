"use server";

import { randomInt } from "node:crypto";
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

export type QuizActionState = {
  error?: string;
  success?: string;
  sessionId?: string;
  quizId?: string;
  timedOut?: boolean;
  isComplete?: boolean;
};

class QuizActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QuizActionError";
  }
}

const uuidSchema = z.string().uuid();
const localDateTimeSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 16) === value;
  }, "Enter a valid date and time.")
  .transform((value) => new Date(`${value}:00.000Z`));

const quizQuestionSchema = z
  .object({
    prompt: z.string().trim().min(3).max(3000),
    type: z.enum(["MULTIPLE_CHOICE", "TRUE_FALSE", "MULTIPLE_SELECT"]),
    points: z.number().finite().positive().max(1000),
    timeLimitSeconds: z.number().int().min(15).max(900),
    options: z.array(
      z.object({
        text: z.string().trim().min(1).max(500),
        isCorrect: z.boolean(),
      }),
    ).min(2).max(8),
  })
  .superRefine((question, context) => {
    const correctCount = question.options.filter((option) => option.isCorrect).length;
    if (correctCount === 0) {
      context.addIssue({
        code: "custom",
        message: "Mark at least one correct option for every question.",
      });
    }
    if (
      question.type !== "MULTIPLE_SELECT" &&
      correctCount !== 1
    ) {
      context.addIssue({
        code: "custom",
        message: "Single-answer questions must have exactly one correct option.",
      });
    }
    if (question.type === "TRUE_FALSE" && question.options.length !== 2) {
      context.addIssue({
        code: "custom",
        message: "True/false questions must have exactly two options.",
      });
    }
  });

const createQuizSchema = z.object({
  courseOfferingId: uuidSchema,
  title: z.string().trim().min(2).max(160),
  instructions: z.string().trim().max(5000),
  showFinalScore: z.boolean(),
  randomiseQuestions: z.boolean(),
  availableFrom: localDateTimeSchema.optional(),
  availableUntil: localDateTimeSchema.optional(),
  questions: z.array(quizQuestionSchema).min(1).max(30),
});

const questionSnapshotSchema = z.object({
  id: uuidSchema,
  prompt: z.string(),
  type: z.enum(["MULTIPLE_CHOICE", "TRUE_FALSE", "MULTIPLE_SELECT"]),
  points: z.number(),
  timeLimitSeconds: z.number(),
  options: z.array(z.object({ id: uuidSchema, text: z.string(), isCorrect: z.boolean() })),
});

const questionsSnapshotSchema = z.array(questionSnapshotSchema);
const answerSchema = z.object({
  sessionId: uuidSchema,
  questionIndex: z.number().int().nonnegative(),
  optionIds: z.array(uuidSchema).max(8),
});

function readString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function readOptionalDateTime(formData: FormData, key: string) {
  const value = readString(formData, key).trim();
  return value || undefined;
}

function parseQuestions(raw: string) {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function validationMessage(error: z.ZodError) {
  return [...new Set(error.issues.map((issue) => issue.message))].join(" ");
}

async function getQuizManager(courseOfferingId: string) {
  const user = await getCurrentUser();
  if (!user) {
    throw new QuizActionError("Your session has expired. Sign in again.");
  }

  if (user.permissions.includes("quizzes.manage")) {
    return user;
  }
  if (!user.permissions.includes("quizzes.manage.assigned")) {
    throw new QuizActionError("You do not have permission to manage quizzes.");
  }

  const staffAssignment = await prisma.courseStaff.findUnique({
    where: {
      courseOfferingId_userId: {
        courseOfferingId,
        userId: user.id,
      },
    },
    select: { id: true },
  });
  if (!staffAssignment) {
    throw new QuizActionError("You can only manage quizzes for your assigned offerings.");
  }
  return user;
}

function actionError(error: unknown): QuizActionState {
  if (error instanceof QuizActionError) {
    return { error: error.message };
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      return { error: "This quiz attempt already exists. Refresh and continue." };
    }
    if (error.code === "P2003" || error.code === "P2025") {
      return { error: "A selected record is no longer available. Refresh and try again." };
    }
    if (error.code === "P2034") {
      return { error: "The quiz changed in another request. Refresh and try again." };
    }
  }
  console.error("Quiz action failed:", error);
  return { error: "We could not save the quiz change. Please try again." };
}

export async function createQuiz(
  _previousState: QuizActionState,
  formData: FormData,
): Promise<QuizActionState> {
  const parsed = createQuizSchema.safeParse({
    courseOfferingId: readString(formData, "courseOfferingId"),
    title: readString(formData, "title"),
    instructions: readString(formData, "instructions"),
    showFinalScore: formData.get("showFinalScore") === "on",
    randomiseQuestions: formData.get("randomiseQuestions") === "on",
    availableFrom: readOptionalDateTime(formData, "availableFrom"),
    availableUntil: readOptionalDateTime(formData, "availableUntil"),
    questions: parseQuestions(readString(formData, "questions")),
  });

  if (!parsed.success) {
    return { error: validationMessage(parsed.error) || "Enter valid quiz questions." };
  }

  try {
    const actor = await getQuizManager(parsed.data.courseOfferingId);
    const now = new Date();
    const isPublished = formData.get("publishNow") === "on";

    if (
      parsed.data.availableFrom &&
      parsed.data.availableUntil &&
      parsed.data.availableFrom >= parsed.data.availableUntil
    ) {
      throw new QuizActionError("The quiz close time must be after its open time.");
    }
    if (
      isPublished &&
      parsed.data.availableUntil &&
      parsed.data.availableUntil <= now
    ) {
      throw new QuizActionError("A published quiz must close in the future.");
    }

    const { quiz, notificationRecipients } = await prisma.$transaction(async (transaction) => {
      const offering = await transaction.courseOffering.findFirst({
        where: {
          id: parsed.data.courseOfferingId,
          course: { isActive: true },
          academicClass: { isActive: true },
          ...(actor.permissions.includes("quizzes.manage")
            ? {}
            : { staff: { some: { userId: actor.id } } }),
        },
        select: {
          id: true,
          classId: true,
          academicYearId: true,
          course: { select: { code: true, title: true } },
        },
      });
      if (!offering) {
        throw new QuizActionError("Choose an active course offering assigned to you.");
      }

      const created = await transaction.quiz.create({
        data: {
          courseOfferingId: offering.id,
          createdById: actor.id,
          title: parsed.data.title,
          instructions: parsed.data.instructions || null,
          status: isPublished ? "PUBLISHED" : "DRAFT",
          availableFrom: parsed.data.availableFrom,
          availableUntil: parsed.data.availableUntil,
          showFinalScore: parsed.data.showFinalScore,
          randomiseQuestions: parsed.data.randomiseQuestions,
          questions: {
            create: parsed.data.questions.map((question, index) => ({
              prompt: question.prompt,
              type: question.type,
              points: question.points,
              timeLimitSeconds: question.timeLimitSeconds,
              position: index,
              options: {
                create: question.options.map((option, position) => ({
                  text: option.text,
                  isCorrect: option.isCorrect,
                  position,
                })),
              },
            })),
          },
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
          }).then((enrollments) => enrollments.map(({ student }) => student.user))
        : [];
      if (isPublished) {
        await createWorkspaceNotifications(transaction, recipients, {
          type: "QUIZ",
          title: `New quiz: ${parsed.data.title}`,
          message: `A new quiz was published for ${offering.course.code} ${offering.course.title}.`,
        });
      }

      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: isPublished ? "QUIZ_PUBLISHED" : "QUIZ_CREATED",
          entityType: "Quiz",
          entityId: created.id,
          metadata: {
            courseOfferingId: offering.id,
            classId: offering.classId,
            academicYearId: offering.academicYearId,
            questionCount: parsed.data.questions.length,
          },
        },
      });
      return { quiz: created, notificationRecipients: recipients };
    });

    if (isPublished) {
      await emailWorkspaceNotification(
        notificationRecipients,
        {
          type: "QUIZ",
          title: `New quiz: ${parsed.data.title}`,
          message: "A new quiz has been published for your course.",
        },
        "/quizzes",
      );
    }

    revalidatePath("/quizzes");
    revalidatePath("/");
    return {
      success: isPublished ? "Quiz published." : "Quiz saved as a draft.",
      quizId: quiz.id,
    };
  } catch (error) {
    return actionError(error);
  }
}

export async function publishQuiz(
  _previousState: QuizActionState,
  formData: FormData,
): Promise<QuizActionState> {
  const quizId = uuidSchema.safeParse(readString(formData, "quizId"));
  if (!quizId.success) {
    return { error: "Choose a valid quiz." };
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      throw new QuizActionError("Your session has expired. Sign in again.");
    }
    if (
      !user.permissions.includes("quizzes.manage") &&
      !user.permissions.includes("quizzes.manage.assigned")
    ) {
      throw new QuizActionError("You do not have permission to publish quizzes.");
    }

    const now = new Date();
    const quiz = await prisma.quiz.findFirst({
      where: {
        id: quizId.data,
        ...(user.permissions.includes("quizzes.manage")
          ? {}
          : { courseOffering: { staff: { some: { userId: user.id } } } }),
      },
      select: {
        id: true,
        title: true,
        status: true,
        availableUntil: true,
        courseOffering: {
          select: {
            classId: true,
            academicYearId: true,
            course: { select: { code: true, title: true } },
          },
        },
        _count: { select: { questions: true } },
      },
    });
    if (!quiz || quiz.status !== "DRAFT") {
      throw new QuizActionError("This draft quiz is unavailable.");
    }
    if (quiz._count.questions === 0) {
      throw new QuizActionError("Add at least one question before publishing.");
    }

    if (quiz.availableUntil && quiz.availableUntil <= now) {
      throw new QuizActionError("Set the quiz close time in the future before publishing.");
    }

    const notificationRecipients = await prisma.$transaction(async (transaction) => {
      const published = await transaction.quiz.updateMany({
        where: {
          id: quiz.id,
          status: "DRAFT",
          OR: [{ availableUntil: null }, { availableUntil: { gt: now } }],
        },
        data: { status: "PUBLISHED" },
      });
      if (published.count !== 1) {
        throw new QuizActionError("The quiz changed in another request. Refresh and retry.");
      }
      const recipients = await transaction.classEnrollment.findMany({
        where: {
          classId: quiz.courseOffering.classId,
          academicYearId: quiz.courseOffering.academicYearId,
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
        type: "QUIZ",
        title: `New quiz: ${quiz.title}`,
        message: `A new quiz was published for ${quiz.courseOffering.course.code} ${quiz.courseOffering.course.title}.`,
      });
      await transaction.auditLog.create({
        data: {
          actorId: user.id,
          action: "QUIZ_PUBLISHED",
          entityType: "Quiz",
          entityId: quiz.id,
        },
      });
      return recipients;
    });

    await emailWorkspaceNotification(
      notificationRecipients,
      {
        type: "QUIZ",
        title: `New quiz: ${quiz.title}`,
        message: "A new quiz has been published for your course.",
      },
      "/quizzes",
    );

    revalidatePath("/quizzes");
    revalidatePath("/");
    return { success: "Quiz published." };
  } catch (error) {
    return actionError(error);
  }
}

export async function startQuiz(
  _previousState: QuizActionState,
  formData: FormData,
): Promise<QuizActionState> {
  const quizId = uuidSchema.safeParse(readString(formData, "quizId"));
  if (!quizId.success) {
    return { error: "Choose a valid quiz." };
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      throw new QuizActionError("Your session has expired. Sign in again.");
    }
    if (!user.permissions.includes("quizzes.take.own")) {
      throw new QuizActionError("You do not have permission to take quizzes.");
    }
    const startLimit = await checkRateLimit("quiz-start", user.id, {
      limit: 10,
      windowSeconds: 60,
    });
    if (!startLimit.allowed) {
      throw new QuizActionError(rateLimitMessage(startLimit.retryAfterSeconds));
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
      throw new QuizActionError("Your account does not have an active student profile.");
    }

    const now = new Date();
    const quiz = await prisma.quiz.findFirst({
      where: {
        id: quizId.data,
        status: "PUBLISHED",
        courseOffering: { course: { isActive: true }, academicClass: { isActive: true } },
      },
      select: {
        id: true,
        title: true,
        randomiseQuestions: true,
        availableFrom: true,
        availableUntil: true,
        courseOffering: {
          select: {
            id: true,
            classId: true,
            academicYearId: true,
            course: { select: { code: true, title: true } },
          },
        },
        questions: {
          select: {
            id: true,
            prompt: true,
            type: true,
            points: true,
            timeLimitSeconds: true,
            position: true,
            options: {
              select: { id: true, text: true, isCorrect: true, position: true },
              orderBy: { position: "asc" },
            },
          },
          orderBy: { position: "asc" },
        },
      },
    });
    if (!quiz || !quiz.questions.length) {
      throw new QuizActionError("This quiz is unavailable.");
    }

    const enrollment = await prisma.classEnrollment.findFirst({
      where: {
        studentId: student.id,
        classId: quiz.courseOffering.classId,
        academicYearId: quiz.courseOffering.academicYearId,
        isActive: true,
      },
      select: { id: true },
    });
    if (!enrollment) {
      throw new QuizActionError("You are not actively enrolled in this quiz's class.");
    }

    const activeAttempt = await prisma.quizSession.findFirst({
      where: { quizId: quiz.id, userId: user.id, status: "IN_PROGRESS" },
      select: { id: true },
    });
    if (activeAttempt) {
      return {
        success: "Resuming your quiz attempt.",
        sessionId: activeAttempt.id,
      };
    }

    const previousAttempt = await prisma.quizSession.findFirst({
      where: { quizId: quiz.id, userId: user.id },
      select: { id: true },
    });
    if (previousAttempt) {
      throw new QuizActionError(
        "You have already used your attempt for this quiz. Retakes are not allowed.",
      );
    }

    if (
      (quiz.availableFrom && quiz.availableFrom > now) ||
      (quiz.availableUntil && quiz.availableUntil <= now)
    ) {
      throw new QuizActionError("This quiz is outside its availability window.");
    }

    const questions = quiz.questions.map((question) => ({
      ...question,
      options: question.options.map(({ id, text, isCorrect }) => ({
        id,
        text,
        isCorrect,
      })),
    }));

    if (quiz.randomiseQuestions) {
      for (let index = questions.length - 1; index > 0; index -= 1) {
        const swapIndex = randomInt(index + 1);
        [questions[index], questions[swapIndex]] = [
          questions[swapIndex],
          questions[index],
        ];
      }
    }

    const validatedSnapshot = questionsSnapshotSchema.safeParse(questions);
    if (!validatedSnapshot.success) {
      throw new QuizActionError("This quiz contains invalid question data.");
    }

    let created;
    let notificationRecipients: NotificationRecipient[] = [];
    let newlyStarted = false;
    try {
      created = await prisma.$transaction(
        async (transaction) => {
        const stillAvailable = await transaction.quiz.findFirst({
          where: {
            id: quiz.id,
            status: "PUBLISHED",
          },
          select: { id: true, availableFrom: true, availableUntil: true },
        });
        if (!stillAvailable) {
          throw new QuizActionError("The quiz is no longer available.");
        }

        const activeStudent = await transaction.student.findFirst({
          where: {
            id: student.id,
            user: {
              status: "ACTIVE",
              userRoles: { some: { role: { name: "STUDENT" } } },
            },
            enrollments: {
              some: {
                classId: quiz.courseOffering.classId,
                academicYearId: quiz.courseOffering.academicYearId,
                isActive: true,
              },
            },
          },
          select: { id: true },
        });
        if (!activeStudent) {
          throw new QuizActionError(
            "Your account or class enrolment is no longer active.",
          );
        }

        const activeAttempt = await transaction.quizSession.findFirst({
          where: {
            quizId: quiz.id,
            userId: user.id,
            status: "IN_PROGRESS",
          },
          select: { id: true },
        });
        if (activeAttempt) {
          return activeAttempt;
        }

        const previousAttempt = await transaction.quizSession.findFirst({
          where: { quizId: quiz.id, userId: user.id },
          select: { id: true },
        });
        if (previousAttempt) {
          throw new QuizActionError(
            "You have already used your attempt for this quiz. Retakes are not allowed.",
          );
        }

        if (
          (stillAvailable.availableFrom && stillAvailable.availableFrom > now) ||
          (stillAvailable.availableUntil && stillAvailable.availableUntil <= now)
        ) {
          throw new QuizActionError("This quiz is outside its availability window.");
        }

        const session = await transaction.quizSession.create({
          data: {
            quizId: quiz.id,
            userId: user.id,
            questionOrder: validatedSnapshot.data.map(({ id }) => id),
            questionSnapshot: {
              questions: validatedSnapshot.data,
            } as Prisma.InputJsonObject,
            currentQuestionIndex: 0,
          },
          select: { id: true },
        });
        const firstQuestion = validatedSnapshot.data[0];
        await transaction.quizQuestionAttempt.create({
          data: {
            quizSessionId: session.id,
            questionId: firstQuestion.id,
            startedAt: now,
            deadlineAt: new Date(now.getTime() + firstQuestion.timeLimitSeconds * 1000),
          },
        });
        await transaction.quizEvent.create({
          data: {
            quizSessionId: session.id,
            eventType: "ATTEMPT_STARTED",
            details: { questionCount: questions.length },
          },
        });
        await transaction.auditLog.create({
          data: {
            actorId: user.id,
            action: "QUIZ_ATTEMPT_STARTED",
            entityType: "QuizSession",
            entityId: session.id,
            metadata: { quizId: quiz.id, questionCount: questions.length },
          },
        });
        notificationRecipients = await transaction.courseStaff.findMany({
          where: {
            courseOfferingId: quiz.courseOffering.id,
            user: { status: "ACTIVE" },
          },
          select: {
            user: {
              select: { id: true, email: true, firstName: true, lastName: true },
            },
          },
        }).then((staff) => staff.map(({ user: recipient }) => recipient));
        await createWorkspaceNotifications(transaction, notificationRecipients, {
          type: "QUIZ",
          title: `Quiz attempt started: ${quiz.courseOffering.course.code}`,
          message: `${user.firstName} ${user.lastName} started "${quiz.title}" for ${quiz.courseOffering.course.title}.`,
        });
        newlyStarted = true;
        return session;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034"
      ) {
        const concurrentAttempt = await prisma.quizSession.findFirst({
          where: { quizId: quiz.id, userId: user.id },
          select: { id: true, status: true },
        });
        if (concurrentAttempt?.status === "IN_PROGRESS") {
          return {
            success: "Resuming your quiz attempt.",
            sessionId: concurrentAttempt.id,
          };
        }
        if (concurrentAttempt) {
          throw new QuizActionError(
            "You have already used your attempt for this quiz. Retakes are not allowed.",
          );
        }
      }
      throw error;
    }

    if (newlyStarted) {
      await emailWorkspaceNotification(
        notificationRecipients,
        {
          type: "QUIZ",
          title: `Quiz attempt started: ${quiz.courseOffering.course.code}`,
          message: `${user.firstName} ${user.lastName} started "${quiz.title}" for ${quiz.courseOffering.course.title}.`,
        },
        "/quizzes",
      );
    }

    revalidatePath("/quizzes");
    revalidatePath("/");
    return { success: "Quiz started.", sessionId: created.id };
  } catch (error) {
    return actionError(error);
  }
}

export async function submitQuizAnswer(
  _previousState: QuizActionState,
  formData: FormData,
): Promise<QuizActionState> {
  let submittedOptionIds: unknown;
  try {
    submittedOptionIds = JSON.parse(readString(formData, "optionIds") || "[]");
  } catch {
    return { error: "Choose valid answer options." };
  }

  const parsed = answerSchema.safeParse({
    sessionId: readString(formData, "sessionId"),
    questionIndex: Number(readString(formData, "questionIndex")),
    optionIds: submittedOptionIds,
  });
  if (!parsed.success) {
    return { error: validationMessage(parsed.error) };
  }

  try {
    const user = await getCurrentUser();
    if (!user) {
      throw new QuizActionError("Your session has expired. Sign in again.");
    }
    if (!user.permissions.includes("quizzes.take.own")) {
      throw new QuizActionError("You do not have permission to submit quiz answers.");
    }
    const answerLimit = await checkRateLimit("quiz-answer", user.id, {
      limit: 30,
      windowSeconds: 60,
    });
    if (!answerLimit.allowed) {
      throw new QuizActionError(rateLimitMessage(answerLimit.retryAfterSeconds));
    }

    const outcome = await prisma.$transaction(
      async (transaction) => {
        const session = await transaction.quizSession.findFirst({
          where: { id: parsed.data.sessionId, userId: user.id },
          select: {
            id: true,
            quizId: true,
            status: true,
            currentQuestionIndex: true,
            questionOrder: true,
            questionSnapshot: true,
          },
        });
        if (!session || session.status !== "IN_PROGRESS") {
          throw new QuizActionError("This quiz attempt is no longer active.");
        }
        if (session.currentQuestionIndex !== parsed.data.questionIndex) {
          throw new QuizActionError("This question has already been handled. Refresh to continue.");
        }

        const order = z.array(uuidSchema).safeParse(session.questionOrder);
        const snapshot = z.object({ questions: questionsSnapshotSchema }).safeParse(
          session.questionSnapshot,
        );
        if (!order.success || !snapshot.success || order.data.length !== snapshot.data.questions.length) {
          throw new QuizActionError("This quiz attempt data is invalid. Contact your instructor.");
        }

        const questionId = order.data[session.currentQuestionIndex];
        const question = snapshot.data.questions.find(({ id }) => id === questionId);
        if (!question) {
          throw new QuizActionError("The current question is unavailable.");
        }

        const attempt = await transaction.quizQuestionAttempt.findUnique({
          where: {
            quizSessionId_questionId: {
              quizSessionId: session.id,
              questionId: question.id,
            },
          },
          select: { id: true, deadlineAt: true, submittedAt: true },
        });
        if (!attempt || attempt.submittedAt) {
          throw new QuizActionError("This question has already been submitted.");
        }

        const selected = [...new Set(parsed.data.optionIds)];
        const allowedIds = new Set(question.options.map(({ id }) => id));
        if (selected.some((optionId) => !allowedIds.has(optionId))) {
          throw new QuizActionError("Your answer contains options from another question.");
        }

        const now = new Date();
        const timedOut = now > attempt.deadlineAt;
        const correctIds = question.options
          .filter(({ isCorrect }) => isCorrect)
          .map(({ id }) => id)
          .sort();
        const responseIds = timedOut ? [] : selected.sort();
        const isCorrect =
          responseIds.length > 0 &&
          responseIds.length === correctIds.length &&
          responseIds.every((id, index) => id === correctIds[index]);
        const pointsAwarded = isCorrect ? question.points : 0;

        const updatedAttempt = await transaction.quizQuestionAttempt.updateMany({
          where: { id: attempt.id, submittedAt: null },
          data: {
            submittedAt: now,
            response: responseIds,
            pointsAwarded,
            isCorrect,
            timedOut,
          },
        });
        if (updatedAttempt.count !== 1) {
          throw new QuizActionError("This answer was already submitted. Refresh to continue.");
        }

        const nextIndex = session.currentQuestionIndex + 1;
        const isComplete = nextIndex >= order.data.length;
        const moved = await transaction.quizSession.updateMany({
          where: {
            id: session.id,
            userId: user.id,
            status: "IN_PROGRESS",
            currentQuestionIndex: session.currentQuestionIndex,
          },
          data: {
            currentQuestionIndex: nextIndex,
            ...(isComplete
              ? { status: "COMPLETED", completedAt: now }
              : {}),
          },
        });
        if (moved.count !== 1) {
          throw new QuizActionError("The quiz attempt changed in another request. Refresh and retry.");
        }

        await transaction.quizEvent.create({
          data: {
            quizSessionId: session.id,
            eventType: timedOut ? "QUESTION_TIMED_OUT" : "QUESTION_SUBMITTED",
            details: { questionId: question.id, questionIndex: session.currentQuestionIndex },
          },
        });

        if (isComplete) {
          const attempts = await transaction.quizQuestionAttempt.findMany({
            where: { quizSessionId: session.id },
            select: { response: true, pointsAwarded: true },
          });
          const totalScore = attempts.reduce(
            (sum, questionAttempt) => sum + questionAttempt.pointsAwarded,
            0,
          );
          const maximumScore = snapshot.data.questions.reduce(
            (sum, snapshotQuestion) => sum + snapshotQuestion.points,
            0,
          );
          const answeredCount = attempts.filter((questionAttempt) => {
            if (!Array.isArray(questionAttempt.response)) {
              return false;
            }
            return questionAttempt.response.length > 0;
          }).length;

          await transaction.quizResult.create({
            data: {
              quizSessionId: session.id,
              totalScore,
              maximumScore,
              percentage: maximumScore ? (totalScore / maximumScore) * 100 : 0,
              answeredCount,
              unansweredCount: order.data.length - answeredCount,
              completedAt: now,
            },
          });
        } else {
          const nextQuestionId = order.data[nextIndex];
          const nextQuestion = snapshot.data.questions.find(
            ({ id }) => id === nextQuestionId,
          );
          if (!nextQuestion) {
            throw new QuizActionError("The next question is unavailable.");
          }
          await transaction.quizQuestionAttempt.create({
            data: {
              quizSessionId: session.id,
              questionId: nextQuestionId,
              startedAt: now,
              deadlineAt: new Date(now.getTime() + nextQuestion.timeLimitSeconds * 1000),
            },
          });
        }

        await transaction.auditLog.create({
          data: {
            actorId: user.id,
            action: isComplete ? "QUIZ_ATTEMPT_COMPLETED" : "QUIZ_QUESTION_SUBMITTED",
            entityType: "QuizSession",
            entityId: session.id,
            metadata: {
              quizId: session.quizId,
              questionIndex: session.currentQuestionIndex,
              timedOut,
              isCorrect,
              pointsAwarded,
            },
          },
        });

        return { isComplete, timedOut };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    revalidatePath("/quizzes");
    revalidatePath(`/quizzes/attempt/${parsed.data.sessionId}`);
    return {
      success: outcome.isComplete
        ? "Quiz completed."
        : outcome.timedOut
          ? "Time expired for that question. Moving to the next question."
          : "Answer recorded.",
      sessionId: parsed.data.sessionId,
      timedOut: outcome.timedOut,
      isComplete: outcome.isComplete,
    };
  } catch (error) {
    return actionError(error);
  }
}
