import { getCourseForumPermissions } from "@/lib/course-forum-policy";
import { prisma } from "@/lib/prisma";

export type CourseForumActor = {
  id: string;
  roles: string[];
  permissions: string[];
};

export async function getCourseForumAccess(
  actor: CourseForumActor,
  courseOfferingId: string,
) {
  const offering = await prisma.courseOffering.findFirst({
    where: {
      id: courseOfferingId,
      course: { isActive: true },
      academicClass: { isActive: true },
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
  });
  if (!offering) return null;

  let isEnrolled = false;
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
      select: { id: true },
    });
    if (student) {
      isEnrolled = Boolean(
        await prisma.classEnrollment.findFirst({
          where: {
            studentId: student.id,
            classId: offering.classId,
            academicYearId: offering.academicYearId,
            isActive: true,
          },
          select: { id: true },
        }),
      );
    }
  }

  const permissions = getCourseForumPermissions({
    roles: actor.roles,
    permissions: actor.permissions,
    isEnrolled,
    isAssignedStaff: offering.staff.length > 0,
  });
  if (!permissions.canAccess) return null;

  return {
    offering,
    canModerate: permissions.canModerate,
  };
}
