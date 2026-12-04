
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const IDLE_LIMIT_MS = 15 * 60 * 1000;

export async function getCurrentUser({
  allowPasswordChange = false,
  activeQuizSessionId,
}: {
  allowPasswordChange?: boolean;
  activeQuizSessionId?: string;
} = {}) {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) return null;

  const now = new Date();
  const idleCutoff = new Date(now.getTime() - IDLE_LIMIT_MS);

  const databaseSession = await prisma.session.findFirst({
    where: {
      id: session.session.id,
      userId: session.user.id,
    },
    select: {
      id: true,
      expiresAt: true,
      lastActivityAt: true,
    },
  });

  if (!databaseSession || databaseSession.expiresAt <= now) {
    return null;
  }

  let validQuizExemption = false;

  if (activeQuizSessionId) {
 const activeAttempt = await prisma.quizSession.findFirst({
  where: {
    id: activeQuizSessionId,
    userId: session.user.id,
    status: "IN_PROGRESS",
  },
  select: { id: true },
});

    validQuizExemption = Boolean(activeAttempt);
  }

  if (databaseSession.lastActivityAt <= idleCutoff && !validQuizExemption) {
    await prisma.session.deleteMany({
      where: {
        id: databaseSession.id,
        userId: session.user.id,
        lastActivityAt: { lte: idleCutoff },
      },
    });

    return null;
  }

  const updated = await prisma.session.updateMany({
  where: {
    id: databaseSession.id,
    userId: session.user.id,
    expiresAt: { gt: now },
  },
  data: { lastActivityAt: now },
});

if (updated.count !== 1) {
  return null;
}

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      phone: true,
      status: true,
      mustChangePassword: true,
      userRoles: {
        select: {
          role: {
            select: {
              name: true,
              permissions: {
                select: {
                  permission: {
                    select: { name: true },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  if (!user || user.status !== "ACTIVE") return null;

  if (user.mustChangePassword && !allowPasswordChange) {
    redirect("/change-password");
  }

  const roles = user.userRoles.map(({ role }) => role.name);

  const permissions = [
    ...new Set(
      user.userRoles.flatMap(({ role }) =>
        role.permissions.map(({ permission }) => permission.name),
      ),
    ),
  ];

  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
    mustChangePassword: user.mustChangePassword,
    roles,
    permissions,
  };
}
