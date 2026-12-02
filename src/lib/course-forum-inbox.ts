import { getCourseForumPermissions } from "@/lib/course-forum-policy";
import { prisma } from "@/lib/prisma";
import type { CourseForumActor } from "@/lib/course-forum-access";
import type { Prisma } from "../../generated/prisma/client";

export async function getCourseForumInbox(actor: CourseForumActor) {
  const canManageAll = actor.permissions.includes("courses.manage");
  const offeringScope: Prisma.CourseOfferingWhereInput[] = [];

  if (actor.permissions.includes("courses.view.assigned")) {
    offeringScope.push({ staff: { some: { userId: actor.id } } });
  }

  let enrollmentPairs: { classId: string; academicYearId: string }[] = [];
  if (
    actor.roles.includes("STUDENT") &&
    actor.permissions.includes("courses.view.enrolled")
  ) {
    const student = await prisma.student.findFirst({
      where: {
        userId: actor.id,
        user: {
          status: "ACTIVE",
          userRoles: { some: { role: { name: "STUDENT" } } },
        },
      },
      select: {
        enrollments: {
          where: { isActive: true },
          select: { classId: true, academicYearId: true },
        },
      },
    });
    enrollmentPairs = student?.enrollments ?? [];
    offeringScope.push(
      ...enrollmentPairs.map(({ classId, academicYearId }) => ({
        classId,
        academicYearId,
      })),
    );
  }

  if (!canManageAll && !offeringScope.length) return [];
  const offerings = await prisma.courseOffering.findMany({
    where: {
      course: { isActive: true },
      academicClass: { isActive: true },
      ...(canManageAll ? {} : { OR: offeringScope }),
    },
    select: {
      id: true,
      classId: true,
      academicYearId: true,
      course: { select: { code: true, title: true } },
      academicClass: { select: { code: true } },
      academicYear: { select: { code: true } },
      semester: { select: { name: true } },
      staff: {
        where: { userId: actor.id },
        select: { id: true },
      },
    },
    orderBy: [
      { academicYear: { startsAt: "desc" } },
      { semester: { number: "desc" } },
      { course: { code: "asc" } },
    ],
    take: 200,
  });
  if (!offerings.length) return [];

  const offeringIds = offerings.map(({ id }) => id);
  const readStates = await prisma.courseForumReadState.findMany({
    where: { userId: actor.id, courseOfferingId: { in: offeringIds } },
    select: { courseOfferingId: true, lastReadAt: true },
  });
  const lastReadAtByOffering = new Map(
    readStates.map(({ courseOfferingId, lastReadAt }) => [courseOfferingId, lastReadAt]),
  );
  const unreadCounts = await prisma.courseChatMessage.groupBy({
    by: ["courseOfferingId"],
    where: {
      courseOfferingId: { in: offeringIds },
      deletedAt: null,
      authorId: { not: actor.id },
      OR: offerings.map(({ id }) => {
        const lastReadAt = lastReadAtByOffering.get(id);
        return lastReadAt
          ? { courseOfferingId: id, createdAt: { gt: lastReadAt } }
          : { courseOfferingId: id };
      }),
    },
    _count: { _all: true },
  });
  const latestMessageDates = await prisma.courseChatMessage.groupBy({
    by: ["courseOfferingId"],
    where: { courseOfferingId: { in: offeringIds }, deletedAt: null },
    _max: { createdAt: true },
  });
  const latestMessages = latestMessageDates.length
    ? await prisma.courseChatMessage.findMany({
        where: {
          OR: latestMessageDates.flatMap(({ courseOfferingId, _max }) =>
            _max.createdAt ? [{ courseOfferingId, createdAt: _max.createdAt }] : [],
          ),
        },
        select: {
          courseOfferingId: true,
          authorId: true,
          body: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: 400,
      })
    : [];

  const unreadByOffering = new Map(
    unreadCounts.map(({ courseOfferingId, _count }) => [
      courseOfferingId,
      _count._all,
    ]),
  );
  const latestByOffering = new Map(
    latestMessages.map((message) => [message.courseOfferingId, message]),
  );
  const enrolledOfferingKeys = new Set(
    enrollmentPairs.map(({ classId, academicYearId }) => `${classId}:${academicYearId}`),
  );

  return offerings.map((offering) => {
    const permissions = getCourseForumPermissions({
      roles: actor.roles,
      permissions: actor.permissions,
      isEnrolled: enrolledOfferingKeys.has(`${offering.classId}:${offering.academicYearId}`),
      isAssignedStaff: offering.staff.length > 0,
    });
    const latest = latestByOffering.get(offering.id);
    return {
      id: offering.id,
      courseCode: offering.course.code,
      courseTitle: offering.course.title,
      classCode: offering.academicClass.code,
      academicYearCode: offering.academicYear.code,
      semesterName: offering.semester.name,
      canModerate: permissions.canModerate,
      unreadCount: unreadByOffering.get(offering.id) ?? 0,
      lastMessagePreview: latest?.body.replace(/\s+/g, " ").trim().slice(0, 90) ?? null,
      lastMessageAt: latest?.createdAt.toISOString() ?? null,
      lastMessageByCurrentUser: latest?.authorId === actor.id,
    };
  });
}
