import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { canViewQuizResults } from "@/lib/quiz-media-access";
import { prisma } from "@/lib/prisma";

type CsvValue = string | number | Date | null | undefined;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BATCH_SIZE = 500;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ quizId: string }> },
) {
  const { quizId } = await params;
  if (!UUID_PATTERN.test(quizId)) return new Response("Invalid quiz identifier.", { status: 400 });

  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return new Response("Authentication required.", { status: 401 });

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      status: true,
      mustChangePassword: true,
      userRoles: { select: { role: { select: { permissions: { select: { permission: { select: { name: true } } } } } } } },
    },
  });
  if (!user || user.status !== "ACTIVE") return new Response("Authentication required.", { status: 401 });
  if (user.mustChangePassword) return new Response("Change your temporary password before exporting results.", { status: 403 });

  const permissions = [...new Set(user.userRoles.flatMap(({ role }) => role.permissions.map(({ permission }) => permission.name)))];
  if (!permissions.includes("quizzes.results.all") && !permissions.includes("quizzes.results.assigned")) {
    return new Response("Quiz result permission required.", { status: 403 });
  }

  const quiz = await prisma.quiz.findUnique({
    where: { id: quizId },
    select: {
      id: true, title: true, courseOfferingId: true,
      courseOffering: { select: {
        course: { select: { code: true, title: true } },
        academicClass: { select: { code: true } },
        academicYear: { select: { code: true } },
        semester: { select: { name: true } },
      } },
    },
  });
  if (!quiz) return new Response("Quiz not found.", { status: 404 });

  const authorized = await canViewQuizResults(session.user.id, permissions, quiz.courseOfferingId);
  if (!authorized) return new Response("You are not assigned to review this quiz results.", { status: 403 });

  const rows: CsvValue[][] = [[
    "student_number", "first_name", "last_name", "quiz_title", "course_code", "course_title",
    "class", "academic_year", "semester", "attempt_status", "started_at", "completed_at",
    "total_score", "maximum_score", "percentage", "answered_count", "unanswered_count",
    "manual_review_count", "grading_status",
  ]];
  let cursor: string | undefined;
  while (true) {
    const attempts = await prisma.quizSession.findMany({
      where: { quizId },
      orderBy: [{ startedAt: "asc" }, { id: "asc" }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: BATCH_SIZE,
      select: {
        id: true, status: true, startedAt: true, completedAt: true,
        user: { select: { firstName: true, lastName: true, studentProfile: { select: { studentNumber: true } } } },
        result: { select: { totalScore: true, maximumScore: true, percentage: true, answeredCount: true, unansweredCount: true, manualReviewCount: true } },
      },
    });
    if (!attempts.length) break;
    for (const attempt of attempts) {
      const result = attempt.result;
      rows.push([
        attempt.user.studentProfile?.studentNumber ?? "", attempt.user.firstName, attempt.user.lastName,
        quiz.title, quiz.courseOffering.course.code, quiz.courseOffering.course.title,
        quiz.courseOffering.academicClass.code, quiz.courseOffering.academicYear.code, quiz.courseOffering.semester.name,
        attempt.status, attempt.startedAt, attempt.completedAt, result?.totalScore ?? "", result?.maximumScore ?? "",
        result?.percentage ?? "", result?.answeredCount ?? "", result?.unansweredCount ?? "", result?.manualReviewCount ?? "",
        !result ? "Not yet scored" : result.manualReviewCount > 0 ? "Manual grading pending" : "Scored",
      ]);
    }
    if (attempts.length < BATCH_SIZE) break;
    cursor = attempts[attempts.length - 1].id;
  }

  const csv = encodeCsv(rows);
  const safeQuizName = quiz.title.normalize("NFKD").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "quiz";
  const date = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="quiz-results-' + safeQuizName + "-" + date + '.csv"',
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function encodeCsv(rows: CsvValue[][]) {
  return "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

function csvCell(value: CsvValue) {
  let text = value instanceof Date ? value.toISOString() : value === null || value === undefined ? "" : String(value);
  if (/^[\s\u0000-\u001f]*[=+\-@]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}