
import { NextResponse } from "next/server";
import { z } from "zod";
import { checkMemoryRateLimit } from "@/lib/memory-rate-limit";
import { prisma } from "@/lib/prisma";
import { draftSchema } from "@/lib/quiz-answer-policy";
import { isSameOriginRequest } from "@/lib/quiz-media-access";
import { getQuizTaker } from "@/lib/quiz-taker";

type RouteContext = { params: Promise<{ sessionId: string }> };

const bodySchema = draftSchema.extend({
  attemptId: z.string().uuid(),
});

const uuidSchema = z.string().uuid();
const noStore = { "Cache-Control": "private, no-store" };

function fail(message: string, status: number) {
  return NextResponse.json(
    { error: message },
    { status, headers: noStore },
  );
}

export async function PUT(request: Request, { params }: RouteContext) {
  if (!isSameOriginRequest(request)) {
    return fail("This request is not allowed.", 403);
  }

  const { sessionId } = await params;

  if (!uuidSchema.safeParse(sessionId).success) {
    return fail("The quiz attempt is unavailable.", 404);
  }

  const taker = await getQuizTaker();

  if (!taker) {
    return fail("Your session has expired. Sign in again.", 401);
  }

  const limit = checkMemoryRateLimit(
    `quiz-draft:${taker.id}`,
    180,
    60_000,
  );

  if (!limit.allowed) {
    return fail("Saving too quickly. Slow down.", 429);
  }

  const parsed = bodySchema.safeParse(
    await request.json().catch(() => null),
  );

  if (!parsed.success) {
    return fail("The draft answer is invalid.", 400);
  }

  // Read the authoritative active question from the database.
  const session = await prisma.quizSession.findFirst({
    where: {
      id: sessionId,
      userId: taker.id,
      status: "IN_PROGRESS",
    },
    select: {
      id: true,
      currentQuestionIndex: true,
      questionOrder: true,
    },
  });

  if (!session) {
    return fail("This quiz attempt is no longer active.", 409);
  }

  const order = z.array(uuidSchema).safeParse(session.questionOrder);

  if (
    !order.success ||
    session.currentQuestionIndex < 0 ||
    session.currentQuestionIndex >= order.data.length
  ) {
    return fail("The current quiz question is unavailable.", 409);
  }

  const activeQuestionId = order.data[session.currentQuestionIndex];
  const now = new Date();

  // The attempt must belong to the active question, not merely this session.
  const updated = await prisma.quizQuestionAttempt.updateMany({
    where: {
      id: parsed.data.attemptId,
      questionId: activeQuestionId,
      submittedAt: null,
      deadlineAt: { gt: now },
      quizSession: {
        id: session.id,
        userId: taker.id,
        status: "IN_PROGRESS",
        currentQuestionIndex: session.currentQuestionIndex,
      },
    },
    data: {
      draftResponse: {
        optionIds: [...new Set(parsed.data.optionIds)],
        answerText: parsed.data.answerText,
      },
      draftSavedAt: now,
    },
  });

  return NextResponse.json(
    { saved: updated.count === 1 },
    { headers: noStore },
  );
}
