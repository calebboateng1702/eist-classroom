import { getCourseForumAccess, type CourseForumActor } from "@/lib/course-forum-access";
import { prisma } from "@/lib/prisma";

export async function getAiAccessibleOfferings(actor: CourseForumActor) {
  const canManageAll = actor.permissions.includes("courses.manage");
  const scope: Array<{ classId: string; academicYearId: string } | { staff: { some: { userId: string } } }> = [];
  if (actor.permissions.includes("courses.view.assigned")) {
    scope.push({ staff: { some: { userId: actor.id } } });
  }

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
    scope.push(...(student?.enrollments ?? []));
  }

  if (!canManageAll && !scope.length) return [];
  return prisma.courseOffering.findMany({
    where: {
      course: { isActive: true },
      academicClass: { isActive: true },
      ...(canManageAll ? {} : { OR: scope }),
    },
    select: {
      id: true,
      course: { select: { code: true, title: true } },
      academicClass: { select: { code: true } },
      academicYear: { select: { code: true } },
      semester: { select: { name: true } },
    },
    orderBy: [
      { academicYear: { startsAt: "desc" } },
      { semester: { number: "desc" } },
      { course: { code: "asc" } },
    ],
    take: 200,
  });
}

export async function getAiCourseAccess(
  actor: CourseForumActor,
  courseOfferingId: string,
) {
  return getCourseForumAccess(actor, courseOfferingId);
}
