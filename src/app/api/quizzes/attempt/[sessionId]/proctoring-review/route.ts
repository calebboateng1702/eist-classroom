import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { canViewQuizResults } from "@/lib/quiz-media-access";
import { prisma } from "@/lib/prisma";

type RouteContext = { params: Promise<{ sessionId: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { error: "Sign in to review webcam snapshots." },
      { status: 401, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const { sessionId } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sessionId)) {
    return NextResponse.json(
      { error: "The quiz attempt is unavailable." },
      { status: 404, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const attempt = await prisma.quizSession.findUnique({
    where: { id: sessionId },
    select: {
      status: true,
      quiz: { select: { courseOfferingId: true } },
    },
  });
  if (!attempt || attempt.status === "IN_PROGRESS") {
    return NextResponse.json(
      { error: "Snapshots are unavailable while an attempt is active." },
      { status: 404, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const authorized = await canViewQuizResults(
    user.id,
    user.permissions,
    attempt.quiz.courseOfferingId,
  );
  if (!authorized) {
    return NextResponse.json(
      { error: "You are not authorized to review this attempt." },
      { status: 403, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const snapshots = await prisma.quizProctoringSnapshot.findMany({
    where: {
      quizSessionId: sessionId,
      expiresAt: { gt: new Date() },
      OR: [
        { hasFlags: true },
        { analysisStatus: { in: ["PENDING", "FAILED"] } },
      ],
    },
    select: {
      id: true,
      capturedAt: true,
      analysisStatus: true,
      flags: true,
      reviewedAt: true,
      reviewOutcome: true,
      reviewNote: true,
      reviewedBy: { select: { firstName: true, lastName: true } },
    },
    orderBy: { capturedAt: "desc" },
    take: 1000,
  });

  const webcamUnavailableEvents = await prisma.quizEvent.findMany({
    where: { quizSessionId: sessionId, eventType: "WEBCAM_UNAVAILABLE" },
    select: { id: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 1000,
  });

  return NextResponse.json(
    { snapshots, webcamUnavailableEvents },
    { headers: { "Cache-Control": "private, no-store, max-age=0" } },
  );
}
