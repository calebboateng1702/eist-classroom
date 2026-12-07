import { headers } from "next/headers";
import { after } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

/**
 * Lightweight identity check for the hot quiz endpoints (answer, draft, video).
 * It verifies in ONE database round trip (queries run in parallel) that the
 * session is still valid and the user may take quizzes, instead of the many
 * sequential queries of getCurrentUser. Quiz attempts are exempt from the idle
 * timeout, so last activity is refreshed after the response is sent.
 */
export async function getQuizTaker() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;

  const now = new Date();
  const [databaseSession, taker] = await Promise.all([
    prisma.session.findFirst({
      where: {
        id: session.session.id,
        userId: session.user.id,
        expiresAt: { gt: now },
      },
      select: { id: true },
    }),
    prisma.user.findFirst({
      where: {
        id: session.user.id,
        status: "ACTIVE",
        mustChangePassword: false,
        userRoles: {
          some: {
            role: {
              permissions: {
                some: { permission: { name: "quizzes.take.own" } },
              },
            },
          },
        },
      },
      select: { id: true },
    }),
  ]);
  if (!databaseSession || !taker) return null;

  after(async () => {
    try {
      await prisma.session.updateMany({
        where: { id: databaseSession.id, userId: taker.id, expiresAt: { gt: new Date() } },
        data: { lastActivityAt: new Date() },
      });
    } catch (error) {
      console.error("Quiz session activity refresh failed:", error);
    }
  });

  return { id: taker.id };
}
