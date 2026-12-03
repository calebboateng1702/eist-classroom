import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import { isSameOriginRequest } from "@/lib/quiz-media-access";
import { checkRateLimit, rateLimitMessage } from "@/lib/rate-limit";
import { prisma } from "@/lib/prisma";

type RouteContext = { params: Promise<{ sessionId: string }> };
const eventSchema = z.object({
  reason: z.enum([
    "permission_denied",
    "no_camera",
    "unsupported",
    "camera_error",
    "capture_error",
  ]),
});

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
  const user = await getCurrentUser();
  if (!user) return responseError("Sign in to continue.", 401);
  if (!user.permissions.includes("quizzes.take.own")) {
    return responseError("You do not have permission to take quizzes.", 403);
  }
  const { sessionId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) {
    return responseError("The quiz attempt is unavailable.", 404);
  }
  const body = await request.json().catch(() => null);
  const parsed = eventSchema.safeParse(body);
  if (!parsed.success) return responseError("The webcam event is invalid.", 400);

  const session = await prisma.quizSession.findFirst({
    where: {
      id: sessionId,
      userId: user.id,
      status: "IN_PROGRESS",
      webcamConsentGiven: true,
      quiz: { webcamProctoringEnabled: true },
    },
    select: { id: true },
  });
  if (!session) return responseError("The quiz attempt is unavailable.", 404);

  const rateLimit = await checkRateLimit("quiz-proctoring-event", user.id, {
    limit: 5,
    windowSeconds: 60,
  });
  if (!rateLimit.allowed) {
    return responseError(rateLimitMessage(rateLimit.retryAfterSeconds), 429);
  }
  const priorEvents = await prisma.quizEvent.count({
    where: { quizSessionId: session.id, eventType: "WEBCAM_UNAVAILABLE" },
  });
  if (priorEvents >= 5) {
    return responseError("The webcam-unavailable event limit has been reached.", 429);
  }

  await prisma.quizEvent.create({
    data: {
      quizSessionId: session.id,
      eventType: "WEBCAM_UNAVAILABLE",
      details: { reason: parsed.data.reason },
    },
  });
  return NextResponse.json(
    { recorded: true },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
