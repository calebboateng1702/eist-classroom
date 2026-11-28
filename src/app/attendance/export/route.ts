import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

type CsvValue = string | number | Date | null | undefined;

export async function GET(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return new Response("Authentication required.", { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      status: true,
      mustChangePassword: true,
      userRoles: {
        select: {
          role: {
            select: {
              name: true,
              permissions: {
                select: { permission: { select: { name: true } } },
              },
            },
          },
        },
      },
    },
  });
  if (!user || user.status !== "ACTIVE") {
    return new Response("Authentication required.", { status: 401 });
  }
  if (user.mustChangePassword) {
    return new Response("Change your temporary password before exporting attendance.", {
      status: 403,
    });
  }

  const roles = user.userRoles.map(({ role }) => role.name);
  const permissions = new Set(
    user.userRoles.flatMap(({ role }) =>
      role.permissions.map(({ permission }) => permission.name),
    ),
  );
  const sessionId = new URL(request.url).searchParams.get("sessionId");
  if (
    permissions.has("attendance.manage") ||
    permissions.has("attendance.view.all")
  ) {
    if (!sessionId || !isUuid(sessionId)) {
      return new Response("A valid sessionId is required.", { status: 400 });
    }
    return exportStaffRegister(sessionId, session.user.id, true);
  }
  if (
    permissions.has("attendance.record") ||
    permissions.has("attendance.view.assigned")
  ) {
    if (!sessionId || !isUuid(sessionId)) {
      return new Response("A valid sessionId is required.", { status: 400 });
    }
    return exportStaffRegister(sessionId, session.user.id, false);
  }
  if (
    permissions.has("attendance.view.own") &&
    roles.includes("STUDENT")
  ) {
    if (sessionId) {
      return new Response("Student exports contain personal attendance history only.", {
        status: 400,
      });
    }
    return exportStudentAttendance(session.user.id);
  }

  return new Response("Attendance export permission required.", { status: 403 });
}

async function exportStaffRegister(
  sessionId: string,
  userId: string,
  viewAll: boolean,
) {
  const attendanceSession = await prisma.attendanceSession.findFirst({
    where: {
      id: sessionId,
      ...(viewAll ? {} : { courseOffering: { staff: { some: { userId } } } }),
    },
    select: {
      id: true,
      title: true,
      startsAt: true,
      endsAt: true,
      classId: true,
      courseOffering: {
        select: {
          course: { select: { code: true, title: true } },
          academicClass: { select: { code: true } },
          academicYear: { select: { code: true } },
          academicYearId: true,
          semester: { select: { name: true } },
        },
      },
      records: {
        select: {
          studentId: true,
          status: true,
          method: true,
          markedAt: true,
        },
      },
    },
  });
  if (!attendanceSession) {
    return new Response("Attendance session unavailable.", { status: 404 });
  }

  const enrollments = await prisma.classEnrollment.findMany({
    where: {
      classId: attendanceSession.classId,
      academicYearId: attendanceSession.courseOffering.academicYearId,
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
          id: true,
          studentNumber: true,
          user: { select: { firstName: true, lastName: true } },
        },
      },
    },
    orderBy: [
      { student: { user: { lastName: "asc" } } },
      { student: { studentNumber: "asc" } },
    ],
    take: 3000,
  });
  const records = new Map(
    attendanceSession.records.map((record) => [record.studentId, record]),
  );
  const offering = attendanceSession.courseOffering;
  const rows: CsvValue[][] = [
    [
      "student_number",
      "first_name",
      "last_name",
      "course_code",
      "course_title",
      "class",
      "academic_year",
      "semester",
      "session",
      "session_starts_at",
      "session_ends_at",
      "attendance_status",
      "check_in_method",
      "marked_at",
    ],
  ];

  for (const { student } of enrollments) {
    const record = records.get(student.id);
    rows.push([
      student.studentNumber,
      student.user.firstName,
      student.user.lastName,
      offering.course.code,
      offering.course.title,
      offering.academicClass.code,
      offering.academicYear.code,
      offering.semester.name,
      attendanceSession.title,
      attendanceSession.startsAt,
      attendanceSession.endsAt,
      record?.status ?? "NOT_RECORDED",
      record?.method ?? "",
      record?.markedAt ?? "",
    ]);
  }
  if (enrollments.length === 3000) {
    rows.push(["NOTE", "", "", "", "", "", "", "", "Roster limited to 3000 students"]);
  }

  return csvResponse(
    encodeCsv(rows),
    `attendance-${offering.course.code}-${attendanceSession.id}.csv`,
  );
}

async function exportStudentAttendance(userId: string) {
  const student = await prisma.student.findFirst({
    where: {
      userId,
      user: {
        status: "ACTIVE",
        userRoles: { some: { role: { name: "STUDENT" } } },
      },
    },
    select: { id: true, studentNumber: true },
  });
  if (!student) {
    return new Response("An active student profile is required.", { status: 404 });
  }

  const enrollments = await prisma.classEnrollment.findMany({
    where: { studentId: student.id, isActive: true },
    select: { classId: true, academicYearId: true },
  });
  const records = enrollments.length
    ? await prisma.attendanceRecord.findMany({
        where: {
          studentId: student.id,
          session: {
            courseOffering: {
              OR: enrollments.map(({ classId, academicYearId }) => ({
                classId,
                academicYearId,
              })),
            },
          },
        },
        select: {
          status: true,
          method: true,
          markedAt: true,
          session: {
            select: {
              title: true,
              startsAt: true,
              endsAt: true,
              courseOffering: {
                select: {
                  course: { select: { code: true, title: true } },
                  academicClass: { select: { code: true } },
                  academicYear: { select: { code: true } },
                  semester: { select: { name: true } },
                },
              },
            },
          },
        },
        orderBy: { markedAt: "desc" },
        take: 1000,
      })
    : [];
  const rows: CsvValue[][] = [
    [
      "student_number",
      "course_code",
      "course_title",
      "class",
      "academic_year",
      "semester",
      "session",
      "session_starts_at",
      "session_ends_at",
      "attendance_status",
      "check_in_method",
      "marked_at",
    ],
    ...records.map((record) => [
      student.studentNumber,
      record.session.courseOffering.course.code,
      record.session.courseOffering.course.title,
      record.session.courseOffering.academicClass.code,
      record.session.courseOffering.academicYear.code,
      record.session.courseOffering.semester.name,
      record.session.title,
      record.session.startsAt,
      record.session.endsAt,
      record.status,
      record.method,
      record.markedAt,
    ]),
  ];
  if (records.length === 1000) {
    rows.push(["NOTE", "", "", "", "", "", "Personal history limited to 1000 records"]);
  }

  return csvResponse(encodeCsv(rows), "my-attendance.csv");
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

function encodeCsv(rows: CsvValue[][]) {
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

function csvCell(value: CsvValue) {
  let text =
    value instanceof Date
      ? value.toISOString()
      : value === null || value === undefined
        ? ""
        : String(value);
  if (/^[\s\u0000-\u001f]*[=+\-@]/.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replaceAll('"', '""')}"`;
}

function csvResponse(csv: string, filename: string) {
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
