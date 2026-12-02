import { prisma } from "@/lib/prisma";
import { expandWeeklySchedule } from "@/lib/calendar-schedule";

export type CalendarEvent = {
  id: string;
  title: string;
  description: string;
  kind:
    | "meeting"
    | "attendance"
    | "assignment"
    | "quiz"
    | "announcement"
    | "presentation";
  startsAt: Date;
  endsAt?: Date | null;
  href: string;
  course: string;
};

export type CalendarAccess = {
  id: string;
  roles: string[];
  permissions: string[];
};

export const calendarRanges = [
  { id: "7", label: "7 days", days: 7 },
  { id: "30", label: "30 days", days: 30 },
  { id: "60", label: "60 days", days: 60 },
] as const;

export function resolveCalendarRange(value: string | null | undefined) {
  return calendarRanges.find((range) => range.id === value) ?? calendarRanges[2];
}

export function canAccessCalendar(user: CalendarAccess) {
  const permissions = new Set(user.permissions);
  return [
    "courses.manage",
    "courses.view.assigned",
    "courses.view.enrolled",
    "attendance.manage",
    "attendance.record",
    "attendance.view.all",
    "attendance.view.assigned",
    "attendance.view.own",
    "assignments.manage",
    "assignments.manage.assigned",
    "assignments.submit.own",
    "quizzes.manage",
    "quizzes.manage.assigned",
    "quizzes.take.own",
    "announcements.manage",
    "announcements.manage.assigned",
    "announcements.view.targeted",
    "reports.view.all",
    "reports.view.assigned",
    "presentations.manage",
    "presentations.manage.assigned",
    "presentations.view.assigned",
    "presentations.view.enrolled",
    "presentations.submit.own",
    "presentations.grade.assigned",
    "presentations.results.own",
  ].some((permission) => permissions.has(permission));
}

export async function getCalendarEvents(
  user: CalendarAccess,
  from: Date,
  until: Date,
): Promise<CalendarEvent[]> {
  const permissions = new Set(user.permissions);
  const canViewAllOfferings = [
    "courses.manage",
    "attendance.manage",
    "attendance.view.all",
    "assignments.manage",
    "quizzes.manage",
    "announcements.manage",
    "reports.view.all",
    "presentations.manage",
  ].some((permission) => permissions.has(permission));
  const isStudent =
    user.roles.includes("STUDENT") &&
    permissions.has("courses.view.enrolled") &&
    !canViewAllOfferings;
  const canViewAssignedOfferings = [
    "courses.view.assigned",
    "attendance.record",
    "attendance.view.assigned",
    "assignments.manage.assigned",
    "quizzes.manage.assigned",
    "announcements.manage.assigned",
    "reports.view.assigned",
    "presentations.manage.assigned",
    "presentations.view.assigned",
    "presentations.grade.assigned",
  ].some((permission) => permissions.has(permission));
  const canViewAnnouncements = [
    "announcements.manage",
    "announcements.manage.assigned",
    "announcements.view.targeted",
  ].some((permission) => permissions.has(permission));

  type Offering = {
    id: string;
    classCode: string;
    courseCode: string;
    courseTitle: string;
  };
  let offerings: Offering[] = [];
  let studentId: string | null = null;

  if (isStudent) {
    const student = await prisma.student.findFirst({
      where: {
        userId: user.id,
        user: {
          status: "ACTIVE",
          userRoles: { some: { role: { name: "STUDENT" } } },
        },
      },
      select: {
        id: true,
        enrollments: {
          where: { isActive: true },
          select: { classId: true, academicYearId: true },
        },
      },
    });
    studentId = student?.id ?? null;
    const enrollments = student?.enrollments ?? [];
    if (enrollments.length) {
      const results = await prisma.courseOffering.findMany({
        where: {
          OR: enrollments.map(({ classId, academicYearId }) => ({
            classId,
            academicYearId,
          })),
          course: { isActive: true },
          academicClass: { isActive: true },
        },
        select: {
          id: true,
          academicClass: { select: { code: true } },
          course: { select: { code: true, title: true } },
        },
        orderBy: [{ academicYear: { startsAt: "desc" } }, { course: { code: "asc" } }],
        take: 200,
      });
      offerings = results.map((item) => ({
        id: item.id,
        classCode: item.academicClass.code,
        courseCode: item.course.code,
        courseTitle: item.course.title,
      }));
    }
  } else if (canViewAllOfferings || canViewAssignedOfferings) {
    const results = await prisma.courseOffering.findMany({
      where: {
        course: { isActive: true },
        academicClass: { isActive: true },
        ...(canViewAllOfferings
          ? {}
          : { staff: { some: { userId: user.id } } }),
      },
      select: {
        id: true,
        academicClass: { select: { code: true } },
        course: { select: { code: true, title: true } },
      },
      orderBy: [{ academicYear: { startsAt: "desc" } }, { course: { code: "asc" } }],
      take: 200,
    });
    offerings = results.map((item) => ({
      id: item.id,
      classCode: item.academicClass.code,
      courseCode: item.course.code,
      courseTitle: item.course.title,
    }));
  }

  const offeringIds = offerings.map(({ id }) => id);
  const offeringById = new Map(offerings.map((offering) => [offering.id, offering]));
  const announcementScope = [
    ...(offeringIds.length ? [{ courseOfferingId: { in: offeringIds } }] : []),
    ...(isStudent || permissions.has("announcements.manage")
      ? [{ courseOfferingId: null, classId: null }]
      : []),
  ];
  const now = new Date();
  const [sessions, assignments, quizzes, announcements, presentations] = await Promise.all([
    offeringIds.length
      ? prisma.attendanceSession.findMany({
          where: {
            courseOfferingId: { in: offeringIds },
            startsAt: { gte: from, lte: until },
          },
          select: {
            id: true,
            title: true,
            startsAt: true,
            endsAt: true,
            courseOfferingId: true,
          },
          orderBy: { startsAt: "asc" },
          take: 200,
        })
      : [],
    offeringIds.length
      ? prisma.assignment.findMany({
          where: {
            courseOfferingId: { in: offeringIds },
            publishedAt: { not: null },
            dueAt: { gte: from, lte: until },
          },
          select: {
            id: true,
            title: true,
            dueAt: true,
            courseOfferingId: true,
          },
          orderBy: { dueAt: "asc" },
          take: 200,
        })
      : [],
    offeringIds.length
      ? prisma.quiz.findMany({
          where: {
            courseOfferingId: { in: offeringIds },
            status: "PUBLISHED",
            OR: [
              { availableFrom: { gte: from, lte: until } },
              { availableUntil: { gte: from, lte: until } },
              {
                AND: [
                  { availableFrom: { lte: now } },
                  { availableUntil: { gte: until } },
                ],
              },
            ],
          },
          select: {
            id: true,
            title: true,
            availableFrom: true,
            availableUntil: true,
            courseOfferingId: true,
          },
          orderBy: { availableFrom: "asc" },
          take: 200,
        })
      : [],
    canViewAnnouncements
      ? prisma.announcement.findMany({
          where: {
            status: "PUBLISHED",
            publishedAt: { gte: from, lte: until },
            OR: announcementScope,
          },
          select: {
            id: true,
            title: true,
            publishedAt: true,
            courseOfferingId: true,
          },
          orderBy: { publishedAt: "asc" },
          take: 200,
        })
      : [],
    offeringIds.length
      ? prisma.presentationEntry.findMany({
          where: {
            OR: [
              { scheduledAt: { gte: from, lte: until } },
              { submissionDueAt: { gte: from, lte: until } },
            ],
            assessment: {
              status: "PUBLISHED",
              courseOfferingId: { in: offeringIds },
            },
            ...(isStudent
              ? { participants: { some: { studentId: studentId ?? "" } } }
              : {}),
          },
          select: {
            id: true,
            title: true,
            topic: true,
            location: true,
            scheduledAt: true,
            submissionDueAt: true,
            durationMinutes: true,
            assessment: {
              select: {
                title: true,
                courseOfferingId: true,
              },
            },
          },
          orderBy: { scheduledAt: "asc" },
          take: 200,
        })
      : [],
  ]);

  const meetingSlots = offeringIds.length
    ? await prisma.courseMeetingSlot.findMany({
        where: {
          courseOfferingId: { in: offeringIds },
          courseOffering: {
            semester: {
              startsAt: { lt: until },
              endsAt: { gte: from },
            },
          },
        },
        select: {
          id: true,
          dayOfWeek: true,
          startMinute: true,
          endMinute: true,
          location: true,
          courseOfferingId: true,
          courseOffering: {
            select: {
              semester: { select: { startsAt: true, endsAt: true } },
            },
          },
        },
        take: 1000,
      })
    : [];
  const recurringMeetingEvents: CalendarEvent[] = [];
  for (const slot of meetingSlots) {
    const offering = offeringById.get(slot.courseOfferingId);
    if (!offering) continue;

    const occurrences = expandWeeklySchedule(
      {
        dayOfWeek: slot.dayOfWeek,
        startMinute: slot.startMinute,
        endMinute: slot.endMinute,
        semesterStartsAt: slot.courseOffering.semester.startsAt,
        semesterEndsAt: slot.courseOffering.semester.endsAt,
      },
      from,
      until,
    );
    for (const occurrence of occurrences) {
      recurringMeetingEvents.push({
        id: `meeting-${slot.id}-${occurrence.dateId}`,
        title: offering.courseTitle,
        description: `${offering.classCode}${slot.location ? ` · ${slot.location}` : ""}`,
        kind: "meeting",
        startsAt: occurrence.startsAt,
        endsAt: occurrence.endsAt,
        href: "/timetable",
        course: offering.courseCode,
      });
    }
  }

  return [
    ...recurringMeetingEvents,
    ...sessions.flatMap((session) => {
      const offering = offeringById.get(session.courseOfferingId);
      return offering
        ? [{
            id: `session-${session.id}`,
            title: session.title,
            description: `${offering.courseTitle} · ${offering.classCode}`,
            kind: "attendance" as const,
            startsAt: session.startsAt,
            endsAt: session.endsAt,
            href: "/attendance",
            course: offering.courseCode,
          }]
        : [];
    }),
    ...assignments.flatMap((assignment) => {
      const offering = offeringById.get(assignment.courseOfferingId);
      return offering && assignment.dueAt
        ? [{
            id: `assignment-${assignment.id}`,
            title: assignment.title,
            description: "Assignment deadline",
            kind: "assignment" as const,
            startsAt: assignment.dueAt,
            href: "/assignments",
            course: offering.courseCode,
          }]
        : [];
    }),
    ...quizzes.flatMap((quiz) => {
      const offering = offeringById.get(quiz.courseOfferingId);
      const eventDate =
        quiz.availableFrom && quiz.availableFrom < from
          ? from
          : quiz.availableFrom ?? quiz.availableUntil;
      return offering && eventDate
        ? [{
            id: `quiz-${quiz.id}`,
            title: quiz.title,
            description: quiz.availableUntil
              ? `Available until ${formatDateTime(quiz.availableUntil)}`
              : "Quiz availability",
            kind: "quiz" as const,
            startsAt: eventDate,
            endsAt: quiz.availableUntil,
            href: "/quizzes",
            course: offering.courseCode,
          }]
        : [];
    }),
    ...announcements.map((announcement) => {
      const offering = announcement.courseOfferingId
        ? offeringById.get(announcement.courseOfferingId)
        : null;
      return {
        id: `announcement-${announcement.id}`,
        title: announcement.title,
        description: offering ? "Course announcement" : "Institution announcement",
        kind: "announcement" as const,
        startsAt: announcement.publishedAt ?? now,
        href: "/announcements",
        course: offering?.courseCode ?? "Institution",
      };
    }),
    ...presentations.flatMap((entry) => {
      const offering = offeringById.get(entry.assessment.courseOfferingId);
      if (!offering) return [];
      const presentationDescription = [
        entry.assessment.title,
        entry.topic,
        entry.location,
      ]
        .filter(Boolean)
        .join(" · ");
      return [
        ...(entry.scheduledAt && entry.scheduledAt >= from && entry.scheduledAt <= until
          ? [{
              id: `presentation-${entry.id}`,
              title: entry.title,
              description: presentationDescription,
              kind: "presentation" as const,
              startsAt: entry.scheduledAt,
              endsAt: entry.durationMinutes
                ? new Date(entry.scheduledAt.getTime() + entry.durationMinutes * 60_000)
                : null,
              href: "/presentations",
              course: offering.courseCode,
            }]
          : []),
        ...(entry.submissionDueAt &&
        entry.submissionDueAt >= from &&
        entry.submissionDueAt <= until
          ? [{
              id: `presentation-deadline-${entry.id}`,
              title: `Submission deadline: ${entry.title}`,
              description: `${entry.assessment.title} · supporting materials due`,
              kind: "presentation" as const,
              startsAt: entry.submissionDueAt,
              endsAt: null,
              href: "/presentations",
              course: offering.courseCode,
            }]
          : []),
      ];
    }),
  ].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

function formatDateTime(value: Date) {
  return new Intl.DateTimeFormat("en-GH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Accra",
  }).format(value);
}
