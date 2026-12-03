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

export async function recordQuizQuestionAnswer(
  transaction: Prisma.TransactionClient,
  input: {
    sessionId: string;
    userId: string;
    questionIndex: number;
    optionIds: string[];
    answerText?: string;
    now: Date;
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
    },
  });
  if (!session || session.status !== "IN_PROGRESS") {
    throw new QuizProgressError("This quiz attempt is no longer active.");
  }
  if (session.currentQuestionIndex !== input.questionIndex) {
    throw new QuizProgressError(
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

  const attempt = await transaction.quizQuestionAttempt.findUnique({
    where: {
      quizSessionId_questionId: {
        quizSessionId: session.id,
        questionId: question.id,
      },
    },
    select: {
      id: true,
      deadlineAt: true,
      submittedAt: true,
      videoStorageKey: true,
      videoUploadedAt: true,
    },
  });
  if (!attempt || attempt.submittedAt) {
    throw new QuizProgressError("This question has already been submitted.");
  }

  const timedOut = isQuizDeadlineExpired(attempt.deadlineAt, input.now);
  const selected = [...new Set(input.optionIds)];
  const allowedIds = new Set(question.options.map(({ id }) => id));
  if (selected.some((optionId) => !allowedIds.has(optionId))) {
    throw new QuizProgressError("Your answer contains options from another question.");
  }

  const correctIds = question.options
    .filter(({ isCorrect }) => isCorrect)
    .map(({ id }) => id)
    .sort();
  const answerText = timedOut ? "" : (input.answerText ?? "").trim();
  const isManualResponse =
    question.type === "SHORT_ANSWER" || question.type === "VIDEO_ANSWER";
  if (question.type === "SHORT_ANSWER" && !timedOut && !answerText) {
    throw new QuizProgressError("Write an answer before submitting.");
  }
  if (
    question.type === "VIDEO_ANSWER" &&
    !timedOut &&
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
  const responseIds = timedOut ? [] : selected.sort();
  const isCorrect = isManualResponse
    ? null
    : responseIds.length > 0 &&
      responseIds.length === correctIds.length &&
      responseIds.every((id, index) => id === correctIds[index]);
  const pointsAwarded =
    isManualResponse ? 0 : isCorrect ? question.points : 0;

  const updatedAttempt = await transaction.quizQuestionAttempt.updateMany({
    where: { id: attempt.id, submittedAt: null },
    data: {
      submittedAt: input.now,
      response: timedOut
        ? Prisma.DbNull
        : question.type === "SHORT_ANSWER"
          ? answerText
          : question.type === "VIDEO_ANSWER"
            ? { kind: "video" }
            : responseIds,
      ...(question.type === "VIDEO_ANSWER" && !timedOut
        ? { videoExpiresAt: addQuizMediaRetentionDays(input.now, 31) }
        : {}),
      pointsAwarded,
      isCorrect,
      timedOut,
    },
  });
  if (updatedAttempt.count !== 1) {
    throw new QuizProgressError("This answer was already submitted. Refresh to continue.");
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
    throw new QuizProgressError("The quiz attempt changed in another request. Refresh and retry.");
  }

  await transaction.quizEvent.create({
    data: {
      quizSessionId: session.id,
      eventType: timedOut ? "QUESTION_TIMED_OUT" : "QUESTION_SUBMITTED",
      details: { questionId: question.id, questionIndex: session.currentQuestionIndex },
    },
  });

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

    const nextDeadline = getNextQuestionDeadline(
      attempt.deadlineAt,
      nextQuestion.timeLimitSeconds,
      timedOut,
      input.now,
    );
    await transaction.quizQuestionAttempt.create({
      data: {
        quizSessionId: session.id,
        questionId: nextQuestionId,
        ...nextDeadline,
      },
    });
  }

  await transaction.auditLog.create({
    data: {
      actorId: input.userId,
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

  return { isComplete, timedOut, isCorrect, pointsAwarded };
}

export async function expireOverdueQuizQuestions(sessionId: string, userId: string) {
  const now = new Date();
  try {
    return await prisma.$transaction(
      async (transaction) => {
        let advanced = false;

        for (let count = 0; count < 30; count += 1) {
          const session = await transaction.quizSession.findFirst({
            where: { id: sessionId, userId, status: "IN_PROGRESS" },
            select: { id: true, currentQuestionIndex: true, questionOrder: true },
          });
          if (!session) return advanced;

          const order = z.array(uuidSchema).safeParse(session.questionOrder);
          const questionId = order.success ? order.data[session.currentQuestionIndex] : null;
          if (!questionId) {
            throw new QuizProgressError("This quiz attempt data is invalid. Contact your instructor.");
          }

          const attempt = await transaction.quizQuestionAttempt.findUnique({
            where: {
              quizSessionId_questionId: { quizSessionId: session.id, questionId },
            },
            select: { deadlineAt: true, submittedAt: true },
          });
          if (!attempt || attempt.submittedAt) {
            throw new QuizProgressError("The current quiz question is unavailable.");
          }
          if (!isQuizDeadlineExpired(attempt.deadlineAt, now)) return advanced;

          await recordQuizQuestionAnswer(transaction, {
            sessionId,
            userId,
            questionIndex: session.currentQuestionIndex,
            optionIds: [],
            now: attempt.deadlineAt,
          });
          advanced = true;
        }

        return advanced;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2034"
    ) {
      const session = await prisma.quizSession.findFirst({
        where: { id: sessionId, userId },
        select: { status: true, currentQuestionIndex: true },
      });
      if (session && (session.status !== "IN_PROGRESS" || session.currentQuestionIndex > 0)) {
        return true;
      }
    }
    throw error;
  }
}
