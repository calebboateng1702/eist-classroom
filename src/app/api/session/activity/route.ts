
import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const IDLE_LIMIT_MS = 15 * 60 * 1000;
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function response(message: string, status: number) {
  return NextResponse.json(
    { error: message },
    {
      status,
      headers: { "Cache-Control": "private, no-store" },
    },
  );
}

export async function POST(request: Request) {
  try {
    const currentSession = await auth.api.getSession({
      headers: await headers(),
    });

    if (!currentSession) {
      return response("Your session has expired. Sign in again.", 401);
    }

    const now = new Date();
    const idleCutoff = new Date(now.getTime() - IDLE_LIMIT_MS);

    const body = await request.json().catch(() => ({}));
    const quizSessionId =
      body &&
      typeof body === "object" &&
      "quizSessionId" in body &&
      typeof body.quizSessionId === "string"
        ? body.quizSessionId
        : undefined;

    let validQuizExemption = false;

    if (quizSessionId) {
      if (!uuidPattern.test(quizSessionId)) {
        return response("Invalid quiz session.", 400);
      }

      const activeAttempt = await prisma.quizSession.findFirst({
  where: {
    id: quizSessionId,
    userId: currentSession.user.id,
    status: "IN_PROGRESS",
  },
  select: { id: true },
});

      validQuizExemption = Boolean(activeAttempt);
    }

    const updated = await prisma.session.updateMany({
      where: {
        id: currentSession.session.id,
        userId: currentSession.user.id,
        expiresAt: { gt: now },
        ...(validQuizExemption
          ? {}
          : { lastActivityAt: { gt: idleCutoff } }),
      },
      data: { lastActivityAt: now },
    });

    if (updated.count !== 1) {
      if (!validQuizExemption) {
        await prisma.session.deleteMany({
          where: {
            id: currentSession.session.id,
            userId: currentSession.user.id,
            lastActivityAt: { lte: idleCutoff },
          },
        });
      }

      return response("Your session has expired. Sign in again.", 401);
    }

    return NextResponse.json(
      { success: true },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch {
    return response("Unable to update session activity.", 500);
  }
}
