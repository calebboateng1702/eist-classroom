import { isIP } from "node:net";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import {
  MAX_INTEGRITY_EVENTS_PER_SESSION,
  integrityEventSchema,
} from "@/lib/quiz-integrity";
import { isSameOriginRequest } from "@/lib/quiz-media-access";
import { checkRateLimit, rateLimitMessage } from "@/lib/rate-limit";

type RouteContext = { params: Promise<{ sessionId: string }> };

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
  const { sessionId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) {
    return responseError("The quiz attempt is unavailable.", 404);
  }
  const user = await getCurrentUser({ activeQuizSessionId: sessionId });
  if (!user) return responseError("Sign in to continue.", 401);
  if (!user.permissions.includes("quizzes.take.own")) {
    return responseError("You do not have permission to take quizzes.", 403);
  }

  const parsed = integrityEventSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!parsed.success) return responseError("The integrity event is invalid.", 400);

  const session = await prisma.quizSession.findFirst({
    where: { id: sessionId, userId: user.id, status: "IN_PROGRESS" },
    select: { id: true },
  });
  if (!session) return responseError("The quiz attempt is unavailable.", 404);

  const limit = await checkRateLimit("quiz-integrity-event", user.id, {
    limit: 40,
    windowSeconds: 60,
  });
  if (!limit.allowed) {
    return responseError(rateLimitMessage(limit.retryAfterSeconds), 429);
  }

  const stored = await prisma.quizEvent.count({
    where: { quizSessionId: session.id },
  });
  if (stored >= MAX_INTEGRITY_EVENTS_PER_SESSION) {
    return responseError("The integrity event limit has been reached.", 429);
  }

  // The first signal of an attempt also records the network location.
  let details: { ipAddress: string | null; userAgent: string | null } | undefined;
  if (parsed.data.type === "MONITOR_STARTED") {
    const already = await prisma.quizEvent.findFirst({
      where: { quizSessionId: session.id, eventType: "MONITOR_STARTED" },
      select: { id: true },
    });
    if (already) {
      return NextResponse.json(
        { recorded: false },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }
    const forwarded = request.headers.get("x-real-ip")?.trim() ?? "";
    details = {
      ipAddress: isIP(forwarded) ? forwarded : null,
      userAgent:
        request.headers.get("user-agent")?.replace(/[\r\n]/g, " ").slice(0, 512) ?? null,
    };
  }

  await prisma.quizEvent.create({
    data: {
      quizSessionId: session.id,
      eventType: parsed.data.type,
      ...(details ? { details } : {}),
    },
  });

  return NextResponse.json(
    { recorded: true },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
