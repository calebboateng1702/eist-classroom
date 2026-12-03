import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import {
  createPrivateUploadUrl,
  deletePrivateDocument,
} from "@/lib/private-file-storage";
import {
  addQuizMediaRetentionDays,
  isSupportedVideoContentType,
  MAX_VIDEO_ANSWER_SECONDS,
} from "@/lib/quiz-proctoring";
import { isSameOriginRequest } from "@/lib/quiz-media-access";
import { checkRateLimit, rateLimitMessage } from "@/lib/rate-limit";
import { prisma } from "@/lib/prisma";

type RouteContext = { params: Promise<{ sessionId: string }> };
const uploadRequestSchema = z.object({
  questionIndex: z.number().int().nonnegative(),
  contentType: z.string().max(100),
});

function responseError(message: string, status: number) {
  return NextResponse.json(
    { error: message },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function POST(request: Request, { params }: RouteContext) {
  if (!isSameOriginRequest(request)) {
    return responseError("This request is not allowed.", 403);
  }
  const user = await getCurrentUser();
  if (!user) return responseError("Sign in to continue.", 401);
  if (!user.permissions.includes("quizzes.take.own")) {
    return responseError("You do not have permission to submit quiz answers.", 403);
  }
  const { sessionId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) {
    return responseError("The quiz attempt is unavailable.", 404);
  }

  const body = await request.json().catch(() => null);
  const parsed = uploadRequestSchema.safeParse(body);
  if (!parsed.success || !isSupportedVideoContentType(parsed.data.contentType)) {
    return responseError("The video format is not supported.", 400);
  }

  const session = await prisma.quizSession.findFirst({
    where: { id: sessionId, userId: user.id, status: "IN_PROGRESS" },
    select: {
      id: true,
      currentQuestionIndex: true,
      questionOrder: true,
    },
  });
  if (!session || session.currentQuestionIndex !== parsed.data.questionIndex) {
    return responseError("This quiz question is no longer active.", 409);
  }
  const questionId = Array.isArray(session.questionOrder)
    ? session.questionOrder[session.currentQuestionIndex]
    : null;
  if (typeof questionId !== "string" || !/^[0-9a-f-]{36}$/i.test(questionId)) {
    return responseError("The current quiz question is unavailable.", 409);
  }
  const attempt = await prisma.quizQuestionAttempt.findUnique({
    where: {
      quizSessionId_questionId: { quizSessionId: session.id, questionId },
    },
    select: {
      id: true,
      deadlineAt: true,
      submittedAt: true,
      videoStorageKey: true,
      question: { select: { type: true, timeLimitSeconds: true } },
    },
  });
  if (
    !attempt ||
    attempt.question.type !== "VIDEO_ANSWER" ||
    attempt.submittedAt ||
    attempt.deadlineAt <= new Date() ||
    attempt.question.timeLimitSeconds > MAX_VIDEO_ANSWER_SECONDS
  ) {
    return responseError("The video answer question is no longer available.", 409);
  }

  const rateLimit = await checkRateLimit("quiz-video-upload", user.id, {
    limit: 5,
    windowSeconds: 60,
  });
  if (!rateLimit.allowed) {
    return responseError(rateLimitMessage(rateLimit.retryAfterSeconds), 429);
  }
  const contentType = parsed.data.contentType.split(";")[0].trim().toLowerCase();
  const extension =
    contentType === "video/webm"
      ? "webm"
      : contentType === "video/quicktime"
        ? "mov"
        : "mp4";

  try {
    if (attempt.videoStorageKey) {
      await deletePrivateDocument(attempt.videoStorageKey);
    }
    const upload = await createPrivateUploadUrl(
      `quiz-videos/${session.id}/${attempt.id}`,
      `answer.${extension}`,
    );
    const updated = await prisma.quizQuestionAttempt.updateMany({
      where: {
        id: attempt.id,
        submittedAt: null,
        quizSession: {
          userId: user.id,
          status: "IN_PROGRESS",
          currentQuestionIndex: parsed.data.questionIndex,
        },
      },
      data: {
        videoStorageKey: upload.key,
        videoFileName: upload.fileName,
        videoContentType: contentType,
        videoSizeBytes: null,
        videoUploadedAt: null,
        videoExpiresAt: addQuizMediaRetentionDays(new Date()),
      },
    });
    if (updated.count !== 1) {
      await deletePrivateDocument(upload.key);
      return responseError("This quiz question is no longer active.", 409);
    }
    return NextResponse.json(
      { signedUrl: upload.signedUrl, contentType },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("Quiz video upload could not be prepared:", error);
    return responseError("A secure video upload could not be prepared.", 503);
  }
}
