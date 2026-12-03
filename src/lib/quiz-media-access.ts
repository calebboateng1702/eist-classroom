import { prisma } from "@/lib/prisma";

export function isSameOriginRequest(request: Request) {
  const origin = request.headers.get("origin");
  return Boolean(origin) && origin === new URL(request.url).origin;
}

export async function canViewQuizResults(
  userId: string,
  permissions: string[],
  courseOfferingId: string,
) {
  if (permissions.includes("quizzes.results.all")) return true;
  if (!permissions.includes("quizzes.results.assigned")) return false;
  const assignment = await prisma.courseStaff.findUnique({
    where: {
      courseOfferingId_userId: { courseOfferingId, userId },
    },
    select: { id: true },
  });
  return Boolean(assignment);
}
