import { prisma } from "@/lib/prisma";

export async function getRecentCourseChatMessages(courseOfferingId: string) {
  const messages = await prisma.courseChatMessage.findMany({
    where: { courseOfferingId, deletedAt: null },
    select: {
      id: true,
      authorId: true,
      body: true,
      createdAt: true,
      author: { select: { firstName: true, lastName: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return messages.reverse();
}

export async function markCourseForumRead(
  userId: string,
  courseOfferingId: string,
  messages: Awaited<ReturnType<typeof getRecentCourseChatMessages>>,
) {
  const latestIncomingAt = messages.reduce<Date | null>(
    (latest, message) =>
      message.authorId !== userId &&
      (!latest || message.createdAt.getTime() > latest.getTime())
        ? message.createdAt
        : latest,
    null,
  );
  const state = await prisma.courseForumReadState.findUnique({
    where: {
      userId_courseOfferingId: { userId, courseOfferingId },
    },
    select: { lastReadAt: true },
  });

  if (!state) {
    const lastReadAt = latestIncomingAt ?? new Date();
    await prisma.courseForumReadState.upsert({
      where: {
        userId_courseOfferingId: { userId, courseOfferingId },
      },
      create: { userId, courseOfferingId, lastReadAt },
      update: {},
    });
    return;
  }

  if (latestIncomingAt && latestIncomingAt > state.lastReadAt) {
    await prisma.courseForumReadState.update({
      where: {
        userId_courseOfferingId: { userId, courseOfferingId },
      },
      data: { lastReadAt: latestIncomingAt },
    });
  }
}
