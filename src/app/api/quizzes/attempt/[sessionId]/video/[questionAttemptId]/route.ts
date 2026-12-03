import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { canViewQuizResults } from "@/lib/quiz-media-access";
import { downloadPrivateDocument } from "@/lib/private-file-storage";
import { prisma } from "@/lib/prisma";

type RouteContext = {
  params: Promise<{ sessionId: string; questionAttemptId: string }>;
};

function notFound() {
  return NextResponse.json(
    { error: "The video answer is unavailable." },
    { status: 404, headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function GET(_request: Request, { params }: RouteContext) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { error: "Sign in to view this answer." },
      { status: 401, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  const { sessionId, questionAttemptId } = await params;
  if (![sessionId, questionAttemptId].every((id) => /^[0-9a-f-]{36}$/i.test(id))) {
    return notFound();
  }

  const attempt = await prisma.quizQuestionAttempt.findFirst({
    where: {
      id: questionAttemptId,
      quizSessionId: sessionId,
      question: { type: "VIDEO_ANSWER" },
      videoStorageKey: { not: null },
      videoUploadedAt: { not: null },
    },
    select: {
      videoStorageKey: true,
      videoFileName: true,
      videoExpiresAt: true,
      quizSession: {
        select: {
          status: true,
          quiz: { select: { courseOfferingId: true } },
        },
      },
    },
  });
  if (
    !attempt ||
    !attempt.videoStorageKey ||
    !attempt.videoFileName ||
    attempt.videoExpiresAt && attempt.videoExpiresAt <= new Date() ||
    attempt.quizSession.status === "IN_PROGRESS"
  ) {
    return notFound();
  }
  if (
    !(await canViewQuizResults(
      user.id,
      user.permissions,
      attempt.quizSession.quiz.courseOfferingId,
    ))
  ) {
    return notFound();
  }

  try {
    return await downloadPrivateDocument(
      attempt.videoStorageKey,
      attempt.videoFileName,
      "inline",
    );
  } catch (error) {
    console.error("Quiz video answer could not be streamed:", error);
    return NextResponse.json(
      { error: "The video answer could not be loaded." },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
