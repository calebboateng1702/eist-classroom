import { NextResponse } from "next/server";
import { after } from "next/server";
import { z } from "zod";
import { checkMemoryRateLimit } from "@/lib/memory-rate-limit";
import { prisma } from "@/lib/prisma";
import {
  MAX_DRAFT_OPTIONS,
  MAX_DRAFT_TEXT_LENGTH,
} from "@/lib/quiz-answer-policy";
import {
  QuizAlreadyHandledError,
  QuizProgressError,
  QuizVideoPendingError,
  recordQuizQuestionAnswer,
} from "@/lib/quiz-attempt-progress";
import { isSameOriginRequest } from "@/lib/quiz-media-access";
import { getQuizTaker } from "@/lib/quiz-taker";

type RouteContext = { params: Promise<{ sessionId: string }> };

const answerSchema = z.object({
  questionIndex: z.number().int().nonnegative().max(1000),
  optionIds: z.array(z.string().uuid()).max(MAX_DRAFT_OPTIONS),
  answerText: z.string().max(MAX_DRAFT_TEXT_LENGTH).optional(),
});

const noStore = { "Cache-Control": "private, no-store" };

function fail(message: string, status: number, code?: string) {
  return NextResponse.json({ error: message, ...(code ? { code } : {}) }, { status, headers: noStore });
}

export async function POST(request: Request, { params }: RouteContext) {
  if (!isSameOriginRequest(request)) return fail("This request is not allowed.", 403);
  const { sessionId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) return fail("The quiz attempt is unavailable.", 404);

  const taker = await getQuizTaker();
  if (!taker) return fail("Your session has expired. Sign in again.", 401);

  const limit = checkMemoryRateLimit(`quiz-answer:${taker.id}`, 60, 60_000);
  if (!limit.allowed) {
    return fail(`Too many attempts. Try again in ${limit.retryAfterSeconds} seconds.`, 429);
  }

  const parsed = answerSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Choose valid answer options.", 400);

  try {
    const outcome = await prisma.$transaction(
      (transaction) =>
        recordQuizQuestionAnswer(transaction, {
          sessionId,
          userId: taker.id,
          questionIndex: parsed.data.questionIndex,
          optionIds: parsed.data.optionIds,
          answerText: parsed.data.answerText,
          now: new Date(),
          deferAudit: true,
        }),
      { timeout: 15_000, maxWait: 10_000 },
    );

    // The audit trail is written after the student already has their response.
    after(async () => {
      try {
        await prisma.auditLog.create({ data: outcome.audit });
      } catch (error) {
        console.error("Quiz audit log write failed:", error);
      }
    });

    return NextResponse.json(
      {
        isComplete: outcome.isComplete,
        timedOut: outcome.timedOut,
        autoSubmitted: outcome.autoSubmitted,
        next: outcome.next,
        serverNow: new Date().toISOString(),
      },
      { headers: noStore },
    );
  } catch (error) {
    if (error instanceof QuizVideoPendingError) {
      return fail(error.message, 409, "VIDEO_PENDING");
    }
    if (error instanceof QuizAlreadyHandledError) {
      return fail(error.message, 409, "ALREADY_HANDLED");
    }
    if (error instanceof QuizProgressError) return fail(error.message, 400);
    console.error("Quiz answer could not be recorded:", error);
    return fail("Your answer could not be saved. Please try again.", 500);
  }
}
