import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

type CsvValue = string | number | Date | null | undefined;

export async function GET() {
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
    return new Response("Change your temporary password before exporting reports.", {
      status: 403,
    });
  }

  const roles = user.userRoles.map(({ role }) => role.name);
  const permissions = new Set(
    user.userRoles.flatMap(({ role }) =>
      role.permissions.map(({ permission }) => permission.name),
    ),
  );
  const viewAll = permissions.has("reports.view.all");
  if (viewAll || permissions.has("reports.view.assigned")) {
    const csv = await staffReportCsv(session.user.id, viewAll);
    return csvResponse(csv, "course-activity-report.csv");
  }
  if (permissions.has("reports.view.own") && roles.includes("STUDENT")) {
    const csv = await studentReportCsv(session.user.id);
    if (csv === null) {
      return new Response("An active student profile is required.", { status: 404 });
    }
    return csvResponse(csv, "my-learning-progress.csv");
  }
  return new Response("Report permission required.", { status: 403 });
}

async function staffReportCsv(userId: string, viewAll: boolean) {
  const offerings = await prisma.courseOffering.findMany({
    where: {
      course: { isActive: true },
      academicClass: { isActive: true },
      ...(viewAll ? {} : { staff: { some: { userId } } }),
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
      { course: { code: "asc" } },
    ],
    take: 200,
  });
  const offeringIds = offerings.map(({ id }) => id);
  const presentationGrades = offeringIds.length
    ? await prisma.presentationGrade.findMany({
        where: {
          entry: { assessment: { courseOfferingId: { in: offeringIds } } },
        },
        select: {
          score: true,
          gradedAt: true,
          entry: {
            select: {
              title: true,
              assessment: {
                select: {
                  title: true,
                  resultsPublishedAt: true,
                  courseOfferingId: true,
                },
              },
            },
          },
        },
        orderBy: { gradedAt: "desc" },
        take: 5000,
      })
    : [];
  const rows: CsvValue[][] = [
    ["report", "course_code", "course_title", "class", "academic_year", "semester", "metric", "value"],
  ];

  const [sessionCounts, assignmentCounts, quizCounts, attendanceMarks, submissions, quizResults] =
    offeringIds.length
      ? await Promise.all([
          prisma.attendanceSession.groupBy({
            by: ["courseOfferingId"],
            where: { courseOfferingId: { in: offeringIds } },
            _count: { _all: true },
          }),
          prisma.assignment.groupBy({
            by: ["courseOfferingId"],
            where: {
              courseOfferingId: { in: offeringIds },
              publishedAt: { not: null },
            },
            _count: { _all: true },
          }),
          prisma.quiz.groupBy({
            by: ["courseOfferingId"],
            where: {
              courseOfferingId: { in: offeringIds },
              status: "PUBLISHED",
            },
            _count: { _all: true },
          }),
          prisma.attendanceRecord.groupBy({
            by: ["status"],
            where: { session: { courseOfferingId: { in: offeringIds } } },
            _count: { _all: true },
          }),
          prisma.assignmentSubmission.count({
            where: {
              status: { in: ["SUBMITTED", "LATE", "GRADED", "RETURNED"] },
              assignment: {
                courseOfferingId: { in: offeringIds },
                publishedAt: { not: null },
              },
            },
          }),
          prisma.quizResult.aggregate({
            where: {
              manualReviewCount: 0,
              quizSession: {
                status: "COMPLETED",
                quiz: {
                  courseOfferingId: { in: offeringIds },
                  status: { in: ["PUBLISHED", "CLOSED", "ARCHIVED"] },
                },
              },
            },
            _avg: { percentage: true },
            _count: { _all: true },
          }),
        ])
      : [[], [], [], [], 0, { _avg: { percentage: null }, _count: { _all: 0 } }];

  const sessionsByOffering = new Map(
    sessionCounts.map(({ courseOfferingId, _count }) => [courseOfferingId, _count._all]),
  );
  const assignmentsByOffering = new Map(
    assignmentCounts.map(({ courseOfferingId, _count }) => [courseOfferingId, _count._all]),
  );
  const quizzesByOffering = new Map(
    quizCounts.map(({ courseOfferingId, _count }) => [courseOfferingId, _count._all]),
  );

  for (const offering of offerings) {
    const dimensions = [
      "course",
      offering.course.code,
      offering.course.title,
      offering.academicClass.code,
      offering.academicYear.code,
      offering.semester.name,
    ];
    rows.push([...dimensions, "attendance_sessions", sessionsByOffering.get(offering.id) ?? 0]);
    rows.push([...dimensions, "published_assignments", assignmentsByOffering.get(offering.id) ?? 0]);
    rows.push([...dimensions, "published_quizzes", quizzesByOffering.get(offering.id) ?? 0]);
  }
  for (const grade of presentationGrades) {
    const offeringId = grade.entry.assessment.courseOfferingId;
    const offering = offerings.find((item) => item.id === offeringId);
    if (!offering) continue;
    rows.push([
      "presentation_grade",
      offering.course.code,
      offering.course.title,
      offering.academicClass.code,
      offering.academicYear.code,
      offering.semester.name,
      `${grade.entry.assessment.title} · ${grade.entry.title}`,
      `${grade.score}/100${grade.entry.assessment.resultsPublishedAt ? " (published)" : " (unpublished)"}`,
    ]);
  }

  const totalSessions = sessionCounts.reduce((total, item) => total + item._count._all, 0);
  const totalAssignments = assignmentCounts.reduce((total, item) => total + item._count._all, 0);
  const totalQuizzes = quizCounts.reduce((total, item) => total + item._count._all, 0);
  rows.push(["summary", "", "", "", "", "", "course_offerings", offerings.length]);
  rows.push(["summary", "", "", "", "", "", "attendance_sessions", totalSessions]);
  rows.push([
    "summary",
    "",
    "",
    "",
    "",
    "",
    "attendance_marks",
    attendanceMarks.reduce((total, item) => total + item._count._all, 0),
  ]);
  rows.push(["summary", "", "", "", "", "", "published_assignments", totalAssignments]);
  rows.push(["summary", "", "", "", "", "", "submitted_work", submissions]);
  rows.push(["summary", "", "", "", "", "", "published_quizzes", totalQuizzes]);
  rows.push(["summary", "", "", "", "", "", "completed_quiz_results", quizResults._count._all]);
  rows.push(["summary", "", "", "", "", "", "graded_presentation_entries", presentationGrades.length]);
  rows.push([
    "summary",
    "",
    "",
    "",
    "",
    "",
    "average_quiz_score_percent",
    quizResults._avg.percentage === null
      ? ""
      : Math.round(quizResults._avg.percentage * 100) / 100,
  ]);
  for (const item of attendanceMarks) {
    rows.push(["attendance_status", "", "", "", "", "", item.status, item._count._all]);
  }
  if (offerings.length === 200) {
    rows.push(["note", "", "", "", "", "", "scope", "Limited to the first 200 course offerings"]);
  }
  if (presentationGrades.length === 5000) {
    rows.push(["note", "", "", "", "", "", "scope", "Presentation grades limited to the first 5,000 records"]);
  }

  return encodeCsv(rows);
}

async function studentReportCsv(userId: string): Promise<string | null> {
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
  if (!student) return null;

  const enrollments = await prisma.classEnrollment.findMany({
    where: { studentId: student.id, isActive: true },
    select: { classId: true, academicYearId: true },
  });
  const offerings = enrollments.length
    ? await prisma.courseOffering.findMany({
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
          course: { select: { code: true, title: true } },
          academicClass: { select: { code: true } },
          academicYear: { select: { code: true } },
          semester: { select: { name: true } },
        },
        orderBy: [
          { academicYear: { startsAt: "desc" } },
          { course: { code: "asc" } },
        ],
        take: 200,
      })
    : [];
  const offeringIds = offerings.map(({ id }) => id);
  const offeringById = new Map(offerings.map((offering) => [offering.id, offering]));
  const rows: CsvValue[][] = [
    ["report", "student_number", "course_code", "course_title", "class", "academic_year", "semester", "item", "status_or_score", "date"],
  ];

  if (offeringIds.length) {
    const [attendance, assignments, results, presentationResults] = await Promise.all([
      prisma.attendanceRecord.findMany({
        where: {
          studentId: student.id,
          session: { courseOfferingId: { in: offeringIds } },
        },
        select: {
          status: true,
          markedAt: true,
          session: {
            select: {
              title: true,
              startsAt: true,
              courseOfferingId: true,
            },
          },
        },
        orderBy: { markedAt: "desc" },
        take: 1000,
      }),
      prisma.assignment.findMany({
        where: {
          courseOfferingId: { in: offeringIds },
          publishedAt: { not: null },
        },
        select: {
          id: true,
          title: true,
          dueAt: true,
          maxScore: true,
          courseOfferingId: true,
          submissions: {
            where: { studentId: student.id },
            select: {
              status: true,
              submittedAt: true,
              feedback: {
                select: { score: true },
                orderBy: { createdAt: "desc" },
                take: 1,
              },
            },
          },
        },
        orderBy: { dueAt: "desc" },
        take: 100,
      }),
      prisma.quizResult.findMany({
        where: {
          manualReviewCount: 0,
          quizSession: {
            userId,
            status: "COMPLETED",
            quiz: {
              courseOfferingId: { in: offeringIds },
              status: { in: ["PUBLISHED", "CLOSED", "ARCHIVED"] },
              showFinalScore: true,
            },
          },
        },
        select: {
          totalScore: true,
          maximumScore: true,
          percentage: true,
          completedAt: true,
          quizSession: {
            select: {
              quiz: {
                select: { title: true, courseOfferingId: true },
              },
            },
          },
        },
        orderBy: { completedAt: "desc" },
        take: 50,
      }),
      prisma.presentationGrade.findMany({
        where: {
          entry: {
            assessment: {
              courseOfferingId: { in: offeringIds },
              resultsPublishedAt: { not: null },
            },
            participants: { some: { studentId: student.id } },
          },
        },
        select: {
          score: true,
          gradedAt: true,
          entry: {
            select: {
              title: true,
              assessment: {
                select: {
                  title: true,
                  courseOfferingId: true,
                },
              },
            },
          },
        },
        orderBy: { gradedAt: "desc" },
        take: 50,
      }),
    ]);

    for (const record of attendance) {
      const offering = offeringById.get(record.session.courseOfferingId);
      if (!offering) continue;
      rows.push([
        "attendance",
        student.studentNumber,
        offering.course.code,
        offering.course.title,
        offering.academicClass.code,
        offering.academicYear.code,
        offering.semester.name,
        record.session.title,
        record.status,
        record.markedAt,
      ]);
    }
    for (const assignment of assignments) {
      const offering = offeringById.get(assignment.courseOfferingId);
      if (!offering) continue;
      const submission = assignment.submissions[0];
      const score = submission?.feedback[0]?.score;
      rows.push([
        "assignment",
        student.studentNumber,
        offering.course.code,
        offering.course.title,
        offering.academicClass.code,
        offering.academicYear.code,
        offering.semester.name,
        assignment.title,
        submission
          ? `${submission.status}${score !== null && score !== undefined ? ` (${score}/${assignment.maxScore})` : ""}`
          : "NOT_SUBMITTED",
        submission?.submittedAt ?? assignment.dueAt,
      ]);
    }
    for (const result of results) {
      const quiz = result.quizSession.quiz;
      const offering = offeringById.get(quiz.courseOfferingId);
      if (!offering) continue;
      rows.push([
        "quiz",
        student.studentNumber,
        offering.course.code,
        offering.course.title,
        offering.academicClass.code,
        offering.academicYear.code,
        offering.semester.name,
        quiz.title,
        `${result.totalScore}/${result.maximumScore} (${Math.round(result.percentage * 100) / 100}%)`,
        result.completedAt,
      ]);
    }
    for (const result of presentationResults) {
      const offering = offeringById.get(result.entry.assessment.courseOfferingId);
      if (!offering) continue;
      rows.push([
        "presentation",
        student.studentNumber,
        offering.course.code,
        offering.course.title,
        offering.academicClass.code,
        offering.academicYear.code,
        offering.semester.name,
        `${result.entry.assessment.title}: ${result.entry.title}`,
        `${result.score}/100`,
        result.gradedAt,
      ]);
    }
    if (
      attendance.length === 1000 ||
      assignments.length === 100 ||
      results.length === 50 ||
      presentationResults.length === 50
    ) {
      rows.push([
        "note",
        student.studentNumber,
        "",
        "",
        "",
        "",
        "",
        "scope",
        "Attendance limited to 1000 marks, assignments to 100, quiz results and presentation results to 50",
        "",
      ]);
    }
  }
  return encodeCsv(rows);
}

function encodeCsv(rows: CsvValue[][]) {
  const lines = rows.map((row) => row.map(csvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}\r\n`;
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
