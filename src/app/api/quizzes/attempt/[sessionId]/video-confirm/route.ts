import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import {
  deletePrivateDocument,
  inspectPrivateDocument,
} from "@/lib/private-file-storage";
import {
  hasSupportedVideoSignature,
  isSupportedVideoContentType,
  MAX_VIDEO_ANSWER_BYTES,
} from "@/lib/quiz-proctoring";
import { isSameOriginRequest } from "@/lib/quiz-media-access";
import { prisma } from "@/lib/prisma";

import {
  VIDEO_UPLOAD_GRACE_SECONDS,
  videoUploadCutoff,
} from "@/lib/quiz-answer-policy";

type RouteContext = { params: Promise<{ sessionId: string }> };
const confirmSchema = z.object({
  questionIndex: z.number().int().nonnegative(),
});

function responseError(message: string, status: number) {
  return NextResponse.json(
    { error: message },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );
}

async function clearFailedUpload(attemptId: string, storageKey: string) {
  let removed = false;

  try {
    await deletePrivateDocument(storageKey);
    removed = true;
  } catch (error) {
    console.error("Invalid quiz video could not be removed:", error);
  }

  if (!removed) return;

  await prisma.quizQuestionAttempt.updateMany({
    where: {
      id: attemptId,
      videoStorageKey: storageKey,
    },
    data: {
      videoStorageKey: null,
      videoFileName: null,
      videoContentType: null,
      videoSizeBytes: null,
      videoUploadedAt: null,
      videoUploadStartedAt: null,
      videoExpiresAt: null,
    },
  });
}

export async function POST(request: Request, { params }: RouteContext) {
  if (!isSameOriginRequest(request)) {
    return responseError("This request is not allowed.", 403);
  }
  const user = await getCurrentUser();
  if (!user) return responseError("Sign in to continue.", 401);
  if (!user.permissions.includes("quizzes.take.own")) {
    return responseError(
      "You do not have permission to submit quiz answers.",
      403,
    );
  }
  const { sessionId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) {
    return responseError("The quiz attempt is unavailable.", 404);
  }
  const body = await request.json().catch(() => null);
  const parsed = confirmSchema.safeParse(body);
  if (!parsed.success)
    return responseError("The quiz question is invalid.", 400);

  const session = await prisma.quizSession.findFirst({
    where: { id: sessionId, userId: user.id, status: "IN_PROGRESS" },
    select: { id: true, currentQuestionIndex: true, questionOrder: true },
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
      submittedAt: true,
      deadlineAt: true,
      videoStorageKey: true,
      videoContentType: true,
      videoUploadedAt: true,
      videoUploadStartedAt: true,
      question: { select: { type: true } },
    },
  });
  if (
    !attempt ||
    attempt.question.type !== "VIDEO_ANSWER" ||
    attempt.submittedAt ||
    !attempt.videoStorageKey ||
    !attempt.videoContentType
  ) {
    return responseError("The video upload is unavailable.", 409);
  }

  if (attempt.videoUploadedAt) {
    return NextResponse.json(
      { uploaded: true },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const uploadStartedAt = attempt.videoUploadStartedAt;

  if (
    !uploadStartedAt ||
    uploadStartedAt >= attempt.deadlineAt ||
    new Date() >
      videoUploadCutoff(attempt.deadlineAt, VIDEO_UPLOAD_GRACE_SECONDS)
  ) {
    return responseError(
      "The video upload deadline or grace period has passed.",
      409,
    );
  }
  let metadata: Awaited<ReturnType<typeof inspectPrivateDocument>>;
  try {
    metadata = await inspectPrivateDocument(attempt.videoStorageKey);
  } catch (error) {
    console.error("Quiz video upload verification failed:", error);
    return responseError("The video upload could not be verified.", 503);
  }
  const validUpload =
    metadata !== null &&
    metadata.fileSize > 0 &&
    metadata.fileSize <= MAX_VIDEO_ANSWER_BYTES &&
    isSupportedVideoContentType(metadata.contentType) &&
    metadata.contentType.split(";")[0].trim().toLowerCase() ===
      attempt.videoContentType &&
    hasSupportedVideoSignature(attempt.videoContentType, metadata.header);
  if (!validUpload || !metadata) {
    await clearFailedUpload(attempt.id, attempt.videoStorageKey);
    return responseError(
      "The video must be a supported format and 10 MB or smaller.",
      400,
    );
  }
  const confirmedAt = new Date();
  if (
    confirmedAt >
    videoUploadCutoff(attempt.deadlineAt, VIDEO_UPLOAD_GRACE_SECONDS)
  ) {
    return responseError("The video upload grace period has passed.", 409);
  }
  const updated = await prisma.quizQuestionAttempt.updateMany({
    where: {
      id: attempt.id,
      submittedAt: null,
      videoStorageKey: attempt.videoStorageKey,
      videoUploadedAt: null,
      videoUploadStartedAt: uploadStartedAt,
      quizSession: {
        userId: user.id,
        status: "IN_PROGRESS",
        currentQuestionIndex: parsed.data.questionIndex,
      },
    },
    data: {
      videoSizeBytes: metadata.fileSize,
      videoUploadedAt: confirmedAt,
    },
  });
  if (updated.count !== 1) {
    return responseError("This quiz question is no longer active.", 409);
  }
  return NextResponse.json(
    { uploaded: true },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
