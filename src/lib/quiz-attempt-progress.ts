import { Prisma } from "../../generated/prisma/client";
import { prisma } from "@/lib/prisma";
import {
  countPendingManualReviews,
  hasQuizResponse,
} from "@/lib/quiz-manual-review";
import {
  getNextQuestionDeadline,
  isQuizDeadlineExpired,
} from "@/lib/quiz-deadline";
import { z } from "zod";
import { addQuizMediaRetentionDays } from "@/lib/quiz-proctoring";
import {
  decideVideoAtDeadline,
  readDraft,
  resolveExpiredResponse,
} from "@/lib/quiz-answer-policy";

const uuidSchema = z.string().uuid();
const questionSchema = z.object({
  id: uuidSchema,
  prompt: z.string(),
  type: z.enum([
    "MULTIPLE_CHOICE",
    "TRUE_FALSE",
    "MULTIPLE_SELECT",
    "SHORT_ANSWER",
    "VIDEO_ANSWER",
  ]),
  points: z.number(),
  timeLimitSeconds: z.number(),
  options: z.array(
    z.object({ id: uuidSchema, text: z.string(), isCorrect: z.boolean() }),
  ),
});
const snapshotSchema = z.object({ questions: z.array(questionSchema) });

export class QuizProgressError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QuizProgressError";
  }
}

/** The answer was already recorded by another request; the client should resync. */
export class QuizAlreadyHandledError extends QuizProgressError {
  constructor(message: string) {
    super(message);
    this.name = "QuizAlreadyHandledError";
  }
}

/** A video that started uploading before the deadline is still finishing. */
export class QuizVideoPendingError extends QuizProgressError {
  constructor() {
    super("Your video is still finishing its upload. Keep this page open.");
    this.name = "QuizVideoPendingError";
  }
}

export type NextQuizQuestion = {
  questionIndex: number;
  attemptId: string;
  deadlineAt: string;
  durationSeconds: number;
  question: {
    prompt: string;
    type: string;
    options: Array<{ id: string; text: string }>;
  };
};

export type QuizAuditEntry = {
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata: Prisma.InputJsonObject;
};

/**
 * Records the answer for the student's current question exactly once. The
 * server decides everything from its own clock:
 *  - before the deadline the submitted answer is graded;
 *  - after it, the last draft saved before the deadline is auto-submitted, or an
 *    empty timed-out response is recorded when there is none;
 *  - a video that started uploading in time may finish inside a bounded grace
 *    window (see quiz-answer-policy).
 * Concurrent requests are safe without Serializable isolation because every
 * write is guarded by a conditional update (submittedAt IS NULL, same index).
 */
export async function recordQuizQuestionAnswer(
  transaction: Prisma.TransactionClient,
  input: {
    sessionId: string;
    userId: string;
    questionIndex: number;
    optionIds: string[];
    answerText?: string;
    now: Date;
    /** Return the audit entry instead of writing it (caller writes it later). */
    deferAudit?: boolean;
  },
) {
  const session = await transaction.quizSession.findFirst({
    where: { id: input.sessionId, userId: input.userId },
    select: {
      id: true,
      quizId: true,
      status: true,
      currentQuestionIndex: true,
      questionOrder: true,
      questionSnapshot: true,
      questionAttempts: {
        where: { submittedAt: null },
        select: {
          id: true,
          questionId: true,
          deadlineAt: true,
          videoStorageKey: true,
          videoUploadedAt: true,
          videoUploadStartedAt: true,
          draftResponse: true,
        },
      },
    },
  });
  if (!session || session.status !== "IN_PROGRESS") {
    throw new QuizProgressError("This quiz attempt is no longer active.");
  }
  if (session.currentQuestionIndex !== input.questionIndex) {
    throw new QuizAlreadyHandledError(
      "This question has already been handled. Refresh to continue.",
    );
  }

  const order = z.array(uuidSchema).safeParse(session.questionOrder);
  const snapshot = snapshotSchema.safeParse(session.questionSnapshot);
  if (!order.success || !snapshot.success || order.data.length !== snapshot.data.questions.length) {
    throw new QuizProgressError("This quiz attempt data is invalid. Contact your instructor.");
  }

  const questionId = order.data[session.currentQuestionIndex];
  const question = snapshot.data.questions.find(({ id }) => id === questionId);
  if (!question) {
    throw new QuizProgressError("The current question is unavailable.");
  }

  const attempt = session.questionAttempts.find(
    (candidate) => candidate.questionId === question.id,
  );
  if (!attempt) {
    throw new QuizAlreadyHandledError("This question has already been submitted.");
  }

  const expired = isQuizDeadlineExpired(attempt.deadlineAt, input.now);
  const allowedIds = new Set(question.options.map(({ id }) => id));
  const isManualResponse =
    question.type === "SHORT_ANSWER" || question.type === "VIDEO_ANSWER";

  let outcome: "submitted" | "auto_submitted" | "timed_out";
  let responseIds: string[] = [];
  let answerText = "";
  let videoAccepted = false;

  if (!expired) {
    const selected = [...new Set(input.optionIds)];
    if (selected.some((optionId) => !allowedIds.has(optionId))) {
      throw new QuizProgressError("Your answer contains options from another question.");
    }
    answerText = (input.answerText ?? "").trim();
    if (question.type === "SHORT_ANSWER" && !answerText) {
      throw new QuizProgressError("Write an answer before submitting.");
    }
    if (
      question.type === "VIDEO_ANSWER" &&
      (!attempt.videoStorageKey || !attempt.videoUploadedAt)
    ) {
      throw new QuizProgressError("Record and upload your video answer before submitting.");
    }
    if (isManualResponse && selected.length) {
      throw new QuizProgressError("Written and video answers cannot include answer options.");
    }
    if (question.type === "VIDEO_ANSWER" && answerText) {
      throw new QuizProgressError("Video answers must be recorded using the video recorder.");
    }
    if (!isManualResponse && answerText) {
      throw new QuizProgressError("This question requires selecting an answer option.");
    }
    responseIds = selected.sort();
    outcome = "submitted";
    videoAccepted = question.type === "VIDEO_ANSWER";
  } else if (question.type === "VIDEO_ANSWER") {
    const decision = decideVideoAtDeadline({
      now: input.now,
      deadlineAt: attempt.deadlineAt,
      uploadStartedAt: attempt.videoUploadStartedAt,
      uploadedAt: attempt.videoUploadedAt,
    });
    if (decision === "wait") throw new QuizVideoPendingError();
    if (decision === "finalize" && attempt.videoStorageKey && attempt.videoUploadedAt) {
      outcome = "submitted";
      videoAccepted = true;
    } else {
      outcome = "timed_out";
    }
  } else {
    // Anything the browser sends after the deadline is ignored: only the draft
    // saved before the deadline can be preserved.
    const resolved = resolveExpiredResponse({
      questionType: question.type,
      draft: readDraft(attempt.draftResponse),
      validOptionIds: allowedIds,
    });
    if (resolved.kind === "draft") {
      outcome = "auto_submitted";
      responseIds = [...resolved.optionIds].sort();
      answerText = resolved.answerText;
    } else {
      outcome = "timed_out";
    }
  }

  const timedOut = outcome === "timed_out";
  const settledAtDeadline = expired && !videoAccepted;
  const submittedAt = settledAtDeadline ? attempt.deadlineAt : input.now;

  const correctIds = question.options
    .filter(({ isCorrect }) => isCorrect)
    .map(({ id }) => id)
    .sort();
  const isCorrect = isManualResponse
    ? null
    : responseIds.length > 0 &&
      responseIds.length === correctIds.length &&
      responseIds.every((id, index) => id === correctIds[index]);
  const pointsAwarded = isManualResponse ? 0 : isCorrect ? question.points : 0;

  const updatedAttempt = await transaction.quizQuestionAttempt.updateMany({
    where: { id: attempt.id, submittedAt: null },
    data: {
      submittedAt,
      response: timedOut
        ? Prisma.DbNull
        : question.type === "SHORT_ANSWER"
          ? answerText
          : question.type === "VIDEO_ANSWER"
            ? { kind: "video" }
            : responseIds,
      ...(question.type === "VIDEO_ANSWER" && videoAccepted
        ? { videoExpiresAt: addQuizMediaRetentionDays(input.now, 31) }
        : {}),
      draftResponse: Prisma.DbNull,
      pointsAwarded,
      isCorrect,
      timedOut,
    },
  });
  if (updatedAttempt.count !== 1) {
    throw new QuizAlreadyHandledError(
      "This answer was already submitted. Refresh to continue.",
    );
  }

  const nextIndex = session.currentQuestionIndex + 1;
  const isComplete = nextIndex >= order.data.length;
  const moved = await transaction.quizSession.updateMany({
    where: {
      id: session.id,
      userId: input.userId,
      status: "IN_PROGRESS",
      currentQuestionIndex: session.currentQuestionIndex,
    },
    data: {
      currentQuestionIndex: nextIndex,
      ...(isComplete ? { status: "COMPLETED", completedAt: input.now } : {}),
    },
  });
  if (moved.count !== 1) {
    throw new QuizAlreadyHandledError(
      "The quiz attempt changed in another request. Refresh and retry.",
    );
  }

  await transaction.quizEvent.create({
    data: {
      quizSessionId: session.id,
      eventType: timedOut
        ? "QUESTION_TIMED_OUT"
        : outcome === "auto_submitted"
          ? "QUESTION_AUTO_SUBMITTED"
          : "QUESTION_SUBMITTED",
      details: {
        questionId: question.id,
        questionIndex: session.currentQuestionIndex,
        ...(expired && videoAccepted
          ? {
              finalizedAfterDeadlineMs: Math.max(
                0,
                input.now.getTime() - attempt.deadlineAt.getTime(),
              ),
            }
          : {}),
      },
    },
  });

  let next: NextQuizQuestion | null = null;

  if (isComplete) {
    await transaction.quizProctoringSnapshot.updateMany({
      where: { quizSessionId: session.id },
      data: { expiresAt: addQuizMediaRetentionDays(input.now) },
    });
    await transaction.quizQuestionAttempt.updateMany({
      where: {
        quizSessionId: session.id,
        question: { type: "VIDEO_ANSWER" },
        submittedAt: { not: null },
        timedOut: false,
        videoStorageKey: { not: null },
      },
      data: { videoExpiresAt: null },
    });
    const attempts = await transaction.quizQuestionAttempt.findMany({
      where: { quizSessionId: session.id },
      select: {
        response: true,
        pointsAwarded: true,
        timedOut: true,
        gradedAt: true,
        question: { select: { type: true } },
      },
    });
    const totalScore = attempts.reduce(
      (sum, questionAttempt) => sum + questionAttempt.pointsAwarded,
      0,
    );
    const maximumScore = snapshot.data.questions.reduce(
      (sum, snapshotQuestion) => sum + snapshotQuestion.points,
      0,
    );
    const answeredCount = attempts.filter(({ response }) => hasQuizResponse(response)).length;
    const manualReviewCount = countPendingManualReviews(attempts.map((item) => ({
      response: item.response,
      questionType: item.question.type,
      timedOut: item.timedOut,
      gradedAt: item.gradedAt,
    })));

    await transaction.quizResult.create({
      data: {
        quizSessionId: session.id,
        totalScore,
        maximumScore,
        percentage: maximumScore ? (totalScore / maximumScore) * 100 : 0,
        answeredCount,
        unansweredCount: order.data.length - answeredCount,
        manualReviewCount,
        completedAt: input.now,
      },
    });
  } else {
    const nextQuestionId = order.data[nextIndex];
    const nextQuestion = snapshot.data.questions.find(({ id }) => id === nextQuestionId);
    if (!nextQuestion) {
      throw new QuizProgressError("The next question is unavailable.");
    }

    // Expired questions hand over from the previous server deadline, so waiting
    // or being offline never buys extra time on the next question.
    const nextDeadline = getNextQuestionDeadline(
      attempt.deadlineAt,
      nextQuestion.timeLimitSeconds,
      settledAtDeadline,
      input.now,
    );
    const createdAttempt = await transaction.quizQuestionAttempt.create({
      data: {
        quizSessionId: session.id,
        questionId: nextQuestionId,
        ...nextDeadline,
      },
      select: { id: true },
    });
    next = {
      questionIndex: nextIndex,
      attemptId: createdAttempt.id,
      deadlineAt: nextDeadline.deadlineAt.toISOString(),
      durationSeconds: nextQuestion.timeLimitSeconds,
      question: {
        prompt: nextQuestion.prompt,
        type: nextQuestion.type,
        options: nextQuestion.options.map(({ id, text }) => ({ id, text })),
      },
    };
  }

  const audit: QuizAuditEntry = {
    actorId: input.userId,
    action: isComplete ? "QUIZ_ATTEMPT_COMPLETED" : "QUIZ_QUESTION_SUBMITTED",
    entityType: "QuizSession",
    entityId: session.id,
    metadata: {
      quizId: session.quizId,
      questionIndex: session.currentQuestionIndex,
      timedOut,
      autoSubmitted: outcome === "auto_submitted",
      isCorrect,
      pointsAwarded,
    },
  };
  if (!input.deferAudit) {
    await transaction.auditLog.create({ data: audit });
  }

  return {
    isComplete,
    timedOut,
    autoSubmitted: outcome === "auto_submitted",
    isCorrect,
    pointsAwarded,
    next,
    audit,
  };
}

/**
 * Settles questions whose server deadline has passed (for example after the
 * student closed the browser). Cheap when nothing is overdue.
 */

export async function expireOverdueQuizQuestions(
  sessionId: string,
  userId: string,
) {
  const overdue = await prisma.quizQuestionAttempt.findFirst({
    where: {
      quizSessionId: sessionId,
      submittedAt: null,
      deadlineAt: { lte: new Date() },
      quizSession: { userId, status: "IN_PROGRESS" },
    },
    select: { id: true },
  });

  if (!overdue) return false;

  let advanced = false;

  // Each overdue question gets its own transaction.
  // This prevents multiple question submissions from accumulating
  // inside one long-running interactive transaction.
  for (let count = 0; count < 30; count += 1) {
    try {
      const result = await prisma.$transaction(
        async (transaction) => {
          const now = new Date();

          const session = await transaction.quizSession.findFirst({
            where: {
              id: sessionId,
              userId,
              status: "IN_PROGRESS",
            },
            select: {
              id: true,
              currentQuestionIndex: true,
              questionOrder: true,
            },
          });

          if (!session) {
            return { advanced: false, stop: true };
          }

          const order = z.array(uuidSchema).safeParse(
            session.questionOrder,
          );

          const questionId = order.success
            ? order.data[session.currentQuestionIndex]
            : null;

          if (!questionId) {
            throw new QuizProgressError(
              "This quiz attempt data is invalid. Contact your instructor.",
            );
          }

          const attempt =
            await transaction.quizQuestionAttempt.findUnique({
              where: {
                quizSessionId_questionId: {
                  quizSessionId: session.id,
                  questionId,
                },
              },
              select: {
                deadlineAt: true,
                submittedAt: true,
              },
            });

          if (!attempt || attempt.submittedAt) {
            throw new QuizAlreadyHandledError(
              "The current quiz question is unavailable.",
            );
          }

          if (!isQuizDeadlineExpired(attempt.deadlineAt, now)) {
            return { advanced: false, stop: true };
          }

          try {
            await recordQuizQuestionAnswer(transaction, {
              sessionId,
              userId,
              questionIndex: session.currentQuestionIndex,
              optionIds: [],
              now,
            });
          } catch (error) {
            // Allow an in-progress video upload to finish.
            if (error instanceof QuizVideoPendingError) {
              return { advanced: false, stop: true };
            }

            throw error;
          }

          return { advanced: true, stop: false };
        },
        {
          timeout: 20_000,
          maxWait: 10_000,
        },
      );

      if (result.advanced) {
        advanced = true;
      }

      if (result.stop) {
        return advanced;
      }
    } catch (error) {
      // Another request may have handled the question first.
      if (error instanceof QuizAlreadyHandledError) {
        return true;
      }

      throw error;
    }
  }

  return advanced;
}
