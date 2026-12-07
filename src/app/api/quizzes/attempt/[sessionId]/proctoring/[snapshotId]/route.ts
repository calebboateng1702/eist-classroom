import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { canViewQuizResults, isSameOriginRequest } from "@/lib/quiz-media-access";
import { deletePrivateDocument, downloadPrivateDocument } from "@/lib/private-file-storage";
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


export async function DELETE(request: Request, { params }: RouteContext) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json(
      { error: "This request is not allowed." },
      { status: 403, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { error: "Sign in to continue." },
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
      id: true,
      storageKey: true,
      quizSession: {
        select: {
          status: true,
          quiz: { select: { courseOfferingId: true } },
        },
      },
    },
  });

  if (!snapshot || snapshot.quizSession.status === "IN_PROGRESS") {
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
    // Remove the private object before deleting its database record. If storage
    // deletion fails, retain the record so an authorized reviewer can retry.
    await deletePrivateDocument(snapshot.storageKey);

    await prisma.$transaction(async (transaction) => {
      const deleted = await transaction.quizProctoringSnapshot.deleteMany({
        where: {
          id: snapshot.id,
          quizSessionId: sessionId,
          quizSession: { status: { not: "IN_PROGRESS" } },
        },
      });

      if (deleted.count !== 1) {
        throw new Error("The snapshot is no longer available to delete.");
      }

      await transaction.auditLog.create({
        data: {
          actorId: user.id,
          action: "QUIZ_PROCTORING_SNAPSHOT_DELETED",
          entityType: "QuizProctoringSnapshot",
          entityId: snapshot.id,
          metadata: { quizSessionId: sessionId },
        },
      });
    });

    return NextResponse.json(
      { success: true },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("Quiz proctoring snapshot deletion failed:", error);
    return NextResponse.json(
      { error: "The snapshot could not be deleted. Please try again." },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
