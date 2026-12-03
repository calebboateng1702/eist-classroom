import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { canViewQuizResults } from "@/lib/quiz-media-access";
import { downloadPrivateDocument } from "@/lib/private-file-storage";
import { prisma } from "@/lib/prisma";

type RouteContext = {
  params: Promise<{ sessionId: string; snapshotId: string }>;
};

function notFound() {
  return NextResponse.json(
    { error: "The proctoring image is unavailable." },
    { status: 404, headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function GET(_request: Request, { params }: RouteContext) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { error: "Sign in to view this image." },
      { status: 401, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  const { sessionId, snapshotId } = await params;
  if (![sessionId, snapshotId].every((id) => /^[0-9a-f-]{36}$/i.test(id))) {
    return notFound();
  }

  const snapshot = await prisma.quizProctoringSnapshot.findFirst({
    where: { id: snapshotId, quizSessionId: sessionId },
    select: {
      storageKey: true,
      expiresAt: true,
      quizSession: {
        select: {
          status: true,
          quiz: { select: { courseOfferingId: true } },
        },
      },
    },
  });
  if (!snapshot || snapshot.expiresAt <= new Date() || snapshot.quizSession.status === "IN_PROGRESS") {
    return notFound();
  }
  if (
    !(await canViewQuizResults(
      user.id,
      user.permissions,
      snapshot.quizSession.quiz.courseOfferingId,
    ))
  ) {
    return notFound();
  }

  try {
    return await downloadPrivateDocument(
      snapshot.storageKey,
      "proctoring-snapshot.jpg",
      "inline",
    );
  } catch (error) {
    console.error("Quiz proctoring image could not be streamed:", error);
    return NextResponse.json(
      { error: "The proctoring image could not be loaded." },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
