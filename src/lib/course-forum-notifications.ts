import { prisma } from "@/lib/prisma";
import type { NotificationRecipient } from "@/lib/notification-delivery";

export async function getCourseForumNotificationRecipients({
  courseOfferingId,
  classId,
  academicYearId,
  includeEnrolledStudents,
  participantUserIds = [],
}: {
  courseOfferingId: string;
  classId: string;
  academicYearId: string;
  includeEnrolledStudents: boolean;
  participantUserIds?: string[];
}): Promise<NotificationRecipient[]> {
  const [enrollments, assignedStaff, participants] = await Promise.all([
    includeEnrolledStudents
      ? prisma.classEnrollment.findMany({
          where: {
            classId,
            academicYearId,
            isActive: true,
            student: {
              user: {
                status: "ACTIVE",
                userRoles: { some: { role: { name: "STUDENT" } } },
              },
            },
          },
          select: {
            student: {
              select: {
                user: {
                  select: { id: true, email: true, firstName: true, lastName: true },
                },
              },
            },
          },
        })
      : Promise.resolve([]),
    prisma.courseStaff.findMany({
      where: {
        courseOfferingId,
        user: { status: "ACTIVE" },
      },
      select: {
        user: {
          select: { id: true, email: true, firstName: true, lastName: true },
        },
      },
    }),
    participantUserIds.length
      ? prisma.user.findMany({
          where: { id: { in: participantUserIds }, status: "ACTIVE" },
          select: { id: true, email: true, firstName: true, lastName: true },
        })
      : Promise.resolve([]),
  ]);
  const recipients = [
    ...enrollments.map(({ student }) => student.user),
    ...assignedStaff.map(({ user }) => user),
    ...participants,
  ];
  return [...new Map(recipients.map((recipient) => [recipient.id, recipient])).values()];
}
