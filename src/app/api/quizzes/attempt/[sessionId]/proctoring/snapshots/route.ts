import { randomUUID } from "node:crypto";
import { after, NextResponse } from "next/server";
import { Prisma } from "../../../../../../../../generated/prisma/client";
import { getCurrentUser } from "@/lib/current-user";
import {
  deletePrivateDocument,
  uploadPrivateDocument,
} from "@/lib/private-file-storage";
import {
  addQuizMediaRetentionDays,
  analyzeQuizProctoringSnapshot,
  MAX_PROCTORING_IMAGE_BYTES,
  PROCTORING_CAPTURE_INTERVAL_MS,
} from "@/lib/quiz-proctoring";
import { isSameOriginRequest } from "@/lib/quiz-media-access";
import { checkRateLimit, rateLimitMessage } from "@/lib/rate-limit";
import { prisma } from "@/lib/prisma";

type RouteContext = { params: Promise<{ sessionId: string }> };

function responseError(message: string, status: number) {
  return NextResponse.json(
    { error: message },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );
}

export const maxDuration = 60;

export async function POST(request: Request, { params }: RouteContext) {
  if (!isSameOriginRequest(request)) {
    return responseError("This request is not allowed.", 403);
  }
  const user = await getCurrentUser();
  if (!user) return responseError("Sign in to continue.", 401);
  if (!user.permissions.includes("quizzes.take.own")) {
    return responseError("You do not have permission to take quizzes.", 403);
  }

  const { sessionId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) {
    return responseError("The quiz attempt is unavailable.", 404);
  }
  const session = await prisma.quizSession.findFirst({
    where: { id: sessionId, userId: user.id, status: "IN_PROGRESS" },
    select: {
      id: true,
      startedAt: true,
      webcamConsentGiven: true,
      quiz: { select: { webcamProctoringEnabled: true } },
    },
  });
  if (!session?.quiz.webcamProctoringEnabled || !session.webcamConsentGiven) {
    return responseError("Webcam snapshots are not enabled for this attempt.", 403);
  }

  const formData = await request.formData().catch(() => null);
  const image = formData?.get("snapshot");
  if (
    !(image instanceof File) ||
    image.type !== "image/jpeg" ||
    image.size === 0 ||
    image.size > MAX_PROCTORING_IMAGE_BYTES
  ) {
    return responseError("The webcam image is invalid or too large.", 400);
  }
  const imageBytes = new Uint8Array(await image.arrayBuffer());
  if (
    imageBytes.length < 3 ||
    imageBytes[0] !== 0xff ||
    imageBytes[1] !== 0xd8 ||
    imageBytes[2] !== 0xff
  ) {
    return responseError("The uploaded image is not a valid JPEG.", 400);
  }

  const now = new Date();
  const captureSlot = Math.floor(
    (now.getTime() - session.startedAt.getTime()) / PROCTORING_CAPTURE_INTERVAL_MS,
  );
  if (captureSlot < 0) return responseError("The capture time is invalid.", 400);

  const rateLimit = await checkRateLimit("quiz-proctoring-snapshot", user.id, {
    limit: 6,
    windowSeconds: 60,
  });
  if (!rateLimit.allowed) {
    return responseError(rateLimitMessage(rateLimit.retryAfterSeconds), 429);
  }
  const existing = await prisma.quizProctoringSnapshot.findUnique({
    where: { quizSessionId_captureSlot: { quizSessionId: session.id, captureSlot } },
    select: { id: true },
  });
  if (existing) return responseError("A snapshot was already recorded for this interval.", 409);

  const snapshotId = randomUUID();
  let uploadedKey: string | null = null;
  try {
    const upload = await uploadPrivateDocument(
      `quiz-proctoring/${session.id}/${snapshotId}`,
      new File([imageBytes], "snapshot.jpg", { type: "image/jpeg" }),
      "image/jpeg",
    );
    uploadedKey = upload.key;
    await prisma.$transaction(async (transaction) => {
      const activeSession = await transaction.quizSession.findFirst({
        where: {
          id: session.id,
          userId: user.id,
          status: "IN_PROGRESS",
          webcamConsentGiven: true,
          quiz: { webcamProctoringEnabled: true },
        },
        select: { id: true },
      });
      if (!activeSession) throw new Error("The quiz attempt is no longer active.");
      await transaction.quizProctoringSnapshot.create({
        data: {
          id: snapshotId,
          quizSessionId: session.id,
          storageKey: upload.key,
          captureSlot,
          capturedAt: now,
          expiresAt: addQuizMediaRetentionDays(now, 31),
        },
      });
    });
  } catch (error) {
    if (uploadedKey) {
      try {
        await deletePrivateDocument(uploadedKey);
      } catch (cleanupError) {
        console.error("Could not remove an unrecorded proctoring image:", cleanupError);
      }
    }
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return responseError("A snapshot was already recorded for this interval.", 409);
    }
    if (error instanceof Error && error.message === "The quiz attempt is no longer active.") {
      return responseError(error.message, 409);
    }
    console.error("Quiz proctoring snapshot could not be stored:", error);
    return responseError("The webcam snapshot could not be securely stored.", 503);
  }

  after(async () => {
    try {
      const flags = await analyzeQuizProctoringSnapshot(imageBytes);
      await prisma.quizProctoringSnapshot.update({
        where: { id: snapshotId },
        data: {
          flags,
          hasFlags: Object.values(flags).some(Boolean),
          analysisStatus: "SUCCEEDED",
        },
      });
    } catch (error) {
      console.error("Quiz proctoring image analysis failed:", error);
      try {
        await prisma.quizProctoringSnapshot.update({
          where: { id: snapshotId },
          data: { analysisStatus: "FAILED", flags: Prisma.DbNull },
        });
      } catch (updateError) {
        console.error("Could not record the failed proctoring analysis:", updateError);
      }
    }
  });

  return NextResponse.json(
    { snapshotId, analysisStatus: "PENDING" },
    { status: 202, headers: { "Cache-Control": "private, no-store" } },
  );
}
