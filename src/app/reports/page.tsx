import { Download } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { WorkspaceHeader as WorkspaceNavigationHeader } from "@/app/workspace-header";

export default function ReportsPage() {
  return (
    <Suspense fallback={<ReportsLoading />}>
      <ReportsContent />
    </Suspense>
  );
}

async function ReportsContent() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  if (user.permissions.includes("reports.view.all")) {
    return <StaffReports userId={user.id} viewAll />;
  }
  if (user.permissions.includes("reports.view.assigned")) {
    return <StaffReports userId={user.id} viewAll={false} />;
  }
  if (user.permissions.includes("reports.view.own")) {
    return <StudentReports userId={user.id} />;
  }

  return (
    <main className="mx-auto max-w-xl px-5 py-20">
      <h1 className="text-xl font-semibold">Reports unavailable</h1>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        Your account does not have report access. Ask an administrator if you
        need this feature.
      </p>
      <BackLink />
    </main>
  );
}

async function StaffReports({
  userId,
  viewAll,
}: {
  userId: string;
  viewAll: boolean;
}) {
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
                  showFinalScore: true,
                },
              },
            },
            _avg: { percentage: true },
            _count: { _all: true },
          }),
        ])
      : [[], [], [], [], 0, { _avg: { percentage: null }, _count: { _all: 0 } }];

  const sessionsByOffering = new Map(
    sessionCounts.map(({ courseOfferingId, _count }) => [
      courseOfferingId,
      _count._all,
    ]),
  );
  const assignmentsByOffering = new Map(
    assignmentCounts.map(({ courseOfferingId, _count }) => [
      courseOfferingId,
      _count._all,
    ]),
  );
  const quizzesByOffering = new Map(
    quizCounts.map(({ courseOfferingId, _count }) => [
      courseOfferingId,
      _count._all,
    ]),
  );
  const attendanceMarkCount = attendanceMarks.reduce(
    (total, { _count }) => total + _count._all,
    0,
  );
  const presentationGrades = offeringIds.length
    ? await prisma.presentationGrade.findMany({
        where: {
          entry: { assessment: { courseOfferingId: { in: offeringIds } } },
        },
        select: {
          score: true,
          entry: {
            select: {
              assessment: { select: { courseOfferingId: true } },
            },
          },
        },
        take: 5000,
      })
    : [];
  const presentationScoresByOffering = new Map<string, number[]>();
  for (const grade of presentationGrades) {
    const offeringId = grade.entry.assessment.courseOfferingId;
    const scores = presentationScoresByOffering.get(offeringId) ?? [];
    scores.push(grade.score);
    presentationScoresByOffering.set(offeringId, scores);
  }

  return (
    <main className="workspace-page mx-auto min-h-screen max-w-6xl px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
      <WorkspaceHeader subtitle={viewAll ? "Institution reports" : "Teaching reports"} />
      <section className="mt-7">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div>
        <h1 className="text-xl font-semibold">Academic activity overview</h1>
        <p className="mt-1 text-sm leading-6 text-slate-500">
          {viewAll
            ? "Summary data for active course offerings across the institution."
            : "Summary data for your assigned active course offerings."}{" "}
          Attendance marks are recorded entries; unmarked sessions are not
          automatically counted as absences.
        </p>
          </div>
          <ExportLink />
        </div>
        {offerings.length === 200 ? (
          <p className="mt-2 text-xs text-slate-500">
            Summary is limited to the first 200 active course offerings.
          </p>
        ) : null}
        {presentationGrades.length === 5000 ? (
          <p className="mt-2 text-xs text-amber-800">Presentation grade summary is limited to 5,000 records.</p>
        ) : null}
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Course offerings" value={offerings.length} />
          <StatCard
            label="Attendance sessions"
            value={sessionCounts.reduce((total, item) => total + item._count._all, 0)}
          />
          <StatCard label="Attendance marks" value={attendanceMarkCount} />
          <StatCard label="Published assignments" value={assignmentCounts.reduce((total, item) => total + item._count._all, 0)} />
          <StatCard label="Submitted work" value={submissions} />
          <StatCard label="Published quizzes" value={quizCounts.reduce((total, item) => total + item._count._all, 0)} />
          <StatCard label="Completed quiz results" value={quizResults._count._all} />
          <StatCard label="Graded presentation entries" value={presentationGrades.length} />
          <StatCard
            label="Average quiz score"
            value={
              quizResults._avg.percentage === null
                ? "—"
                : `${Math.round(quizResults._avg.percentage)}%`
            }
          />
        </div>
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Course activity</h2>
        {offerings.length ? (
          <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Course offering</th>
                    <th className="px-4 py-3 font-semibold">Sessions</th>
                    <th className="px-4 py-3 font-semibold">Assignments</th>
                    <th className="px-4 py-3 font-semibold">Quizzes</th>
                    <th className="px-4 py-3 font-semibold">Presentation grades</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {offerings.map((offering) => (
                    <tr key={offering.id}>
                      <td className="px-4 py-3">
                        <p className="font-medium">
                          {offering.course.code} — {offering.course.title}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {offering.academicClass.code}, {offering.academicYear.code},{" "}
                          {offering.semester.name}
                        </p>
                      </td>
                      <td className="px-4 py-3">{sessionsByOffering.get(offering.id) ?? 0}</td>
                      <td className="px-4 py-3">{assignmentsByOffering.get(offering.id) ?? 0}</td>
                      <td className="px-4 py-3">{quizzesByOffering.get(offering.id) ?? 0}</td>
                      <td className="px-4 py-3">
                        {presentationScoresByOffering.get(offering.id)?.length ?? 0}
                        {presentationScoresByOffering.has(offering.id)
                          ? ` · avg ${average(presentationScoresByOffering.get(offering.id) ?? [])}/100`
                          : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {offerings.length === 200 ? (
              <p className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
                Showing the first 200 active course offerings.
              </p>
            ) : null}
          </div>
        ) : (
          <EmptyState>No active course offerings are available in your report scope.</EmptyState>
        )}
      </section>
    </main>
  );
}

async function StudentReports({ userId }: { userId: string }) {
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
    return (
      <main className="workspace-page mx-auto min-h-screen max-w-4xl px-5 py-8 sm:px-8 sm:py-10">
        <WorkspaceHeader subtitle="My progress" />
        <EmptyState>
          Your account does not have an active student profile. Contact your
          administrator.
        </EmptyState>
      </main>
    );
  }

  const enrollments = await prisma.classEnrollment.findMany({
    where: { studentId: student.id, isActive: true },
    select: { classId: true, academicYearId: true },
  });
  const enrolledOfferings = enrollments.length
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
  const offeringIds = enrolledOfferings.map(({ id }) => id);

  const [
    sessionCount,
    attendanceMarks,
    publishedAssignments,
    gradedAssignments,
    quizResults,
    quizSummary,
    presentationResults,
  ] =
    offeringIds.length
      ? await Promise.all([
          prisma.attendanceSession.count({
            where: { courseOfferingId: { in: offeringIds } },
          }),
          prisma.attendanceRecord.groupBy({
            by: ["status"],
            where: {
              studentId: student.id,
              session: { courseOfferingId: { in: offeringIds } },
            },
            _count: { _all: true },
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
              courseOffering: {
                select: { course: { select: { code: true } } },
              },
              submissions: {
                where: { studentId: student.id },
                select: {
                  status: true,
                  submittedAt: true,
                  feedback: {
                    select: { score: true, createdAt: true },
                    orderBy: { createdAt: "desc" },
                    take: 1,
                  },
                },
              },
            },
            orderBy: { dueAt: "desc" },
            take: 100,
          }),
          prisma.assignmentSubmission.count({
            where: {
              studentId: student.id,
              status: "GRADED",
              assignment: {
                courseOfferingId: { in: offeringIds },
                publishedAt: { not: null },
              },
            },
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
                    select: {
                      title: true,
                      courseOffering: { select: { course: { select: { code: true } } } },
                    },
                  },
                },
              },
            },
            orderBy: { completedAt: "desc" },
            take: 50,
          }),
          prisma.quizResult.aggregate({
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
            _avg: { percentage: true },
            _count: { _all: true },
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
              id: true,
              score: true,
              gradedAt: true,
              entry: {
                select: {
                  title: true,
                  assessment: {
                    select: {
                      title: true,
                      courseOffering: { select: { course: { select: { code: true } } } },
                    },
                  },
                },
              },
            },
            orderBy: { gradedAt: "desc" },
            take: 50,
          }),
        ])
      : [0, [], [], 0, [], { _avg: { percentage: null }, _count: { _all: 0 } }, []];

  const attendanceMarkCount = attendanceMarks.reduce(
    (total, { _count }) => total + _count._all,
    0,
  );

  return (
    <main className="workspace-page mx-auto min-h-screen max-w-6xl px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
      <WorkspaceHeader subtitle={`My progress · ${student.studentNumber}`} />
      <section className="mt-7">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div>
        <h1 className="text-xl font-semibold">Learning progress</h1>
        <p className="mt-1 text-sm leading-6 text-slate-500">
          Your report includes active enrolments and your own assessment results.
          Attendance marks are recorded entries; unmarked sessions are not
          automatically counted as absences.
        </p>
          </div>
          <ExportLink />
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Active course offerings" value={enrolledOfferings.length} />
          <StatCard label="Attendance sessions" value={sessionCount} />
          <StatCard label="Attendance marks" value={attendanceMarkCount} />
          <StatCard label="Graded assignments" value={gradedAssignments} />
          <StatCard label="Completed quizzes" value={quizSummary._count._all} />
          <StatCard label="Published presentation results" value={presentationResults.length} />
          <StatCard
            label="Average quiz score"
            value={
              quizSummary._avg.percentage === null
                ? "—"
                : `${Math.round(quizSummary._avg.percentage)}%`
            }
          />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {attendanceMarks.length ? (
            attendanceMarks.map(({ status, _count }) => (
              <span
                key={status}
                className="rounded-full bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-800"
              >
                {status.replaceAll("_", " ")}: {_count._all}
              </span>
            ))
          ) : (
            <p className="text-sm text-slate-500">No attendance marks recorded yet.</p>
          )}
        </div>
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Published presentation results</h2>
        {presentationResults.length ? (
          <div className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white px-4">
            {presentationResults.map((result) => (
              <article key={result.id} className="flex flex-col gap-1 py-4 sm:flex-row sm:justify-between">
                <div>
                  <h3 className="text-sm font-semibold">{result.entry.assessment.title}: {result.entry.title}</h3>
                  <p className="mt-1 text-xs text-slate-500">{result.entry.assessment.courseOffering.course.code} · {formatDate(result.gradedAt)}</p>
                </div>
                <p className="text-sm font-medium text-slate-700">{result.score.toFixed(2)}/100</p>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState>No published presentation results are available for your active enrolments.</EmptyState>
        )}
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Recent assignments</h2>
        {publishedAssignments.length ? (
          <div className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white px-4">
            {publishedAssignments.map((assignment) => {
              const submission = assignment.submissions[0];
              const feedback = submission?.feedback[0];
              return (
                <article key={assignment.id} className="flex flex-col gap-1 py-4 sm:flex-row sm:justify-between">
                  <div>
                    <h3 className="text-sm font-semibold">{assignment.title}</h3>
                    <p className="mt-1 text-xs text-slate-500">
                      {assignment.courseOffering.course.code}
                      {assignment.dueAt ? ` · Due ${formatDate(assignment.dueAt)}` : ""}
                    </p>
                  </div>
                  <p className="text-sm text-slate-600">
                    {submission
                      ? `${submission.status.replaceAll("_", " ")}${
                          feedback?.score !== null && feedback?.score !== undefined
                            ? ` · Score ${feedback.score}/${assignment.maxScore}`
                            : ""
                        }`
                      : "Not submitted"}
                  </p>
                </article>
              );
            })}
          </div>
        ) : (
          <EmptyState>No published assignments are available for your active enrolments.</EmptyState>
        )}
        {publishedAssignments.length === 100 ? (
          <p className="mt-2 text-xs text-slate-500">Showing the latest 100 assignments.</p>
        ) : null}
      </section>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">Recent quiz results</h2>
        {quizResults.length ? (
          <div className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white px-4">
            {quizResults.map((result, index) => (
              <article
                key={`${result.completedAt.toISOString()}-${index}`}
                className="flex flex-col gap-1 py-4 sm:flex-row sm:justify-between"
              >
                <div>
                  <h3 className="text-sm font-semibold">{result.quizSession.quiz.title}</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    {result.quizSession.quiz.courseOffering.course.code} ·{" "}
                    {formatDate(result.completedAt)}
                  </p>
                </div>
                <p className="text-sm font-medium text-slate-700">
                  {result.totalScore}/{result.maximumScore} · {Math.round(result.percentage)}%
                </p>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState>No completed quiz results are available yet.</EmptyState>
        )}
        {quizResults.length === 50 ? (
          <p className="mt-2 text-xs text-slate-500">Showing your latest 50 quiz results.</p>
        ) : null}
      </section>
    </main>
  );
}

function WorkspaceHeader({ subtitle }: { subtitle: string }) {
  return <WorkspaceNavigationHeader subtitle={subtitle} />;
}

function ExportLink() {
  return (
    <a
      href="/reports/export"
      className="inline-flex w-fit shrink-0 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
    >
      <Download size={16} aria-hidden="true" />
      Export CSV
    </a>
  );
}

function BackLink() {
  return (
    <Link
      href="/"
      className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-white"
    >
      Overview
    </Link>
  );
}

function StatCard({ label, value }: { label: string; value: number | string }) {
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="mt-2 text-2xl font-semibold tracking-tight">{value}</p>
    </article>
  );
}

function EmptyState({ children }: { children: ReactNode }) {
  return (
    <p className="mt-3 rounded-xl border border-slate-200 bg-white px-4 py-5 text-sm text-slate-500">
      {children}
    </p>
  );
}

function ReportsLoading() {
  return (
    <main className="mx-auto max-w-4xl px-5 py-10" aria-busy="true">
      <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
      <div className="mt-8 grid gap-3 sm:grid-cols-2">
        <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
        <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
      </div>
    </main>
  );
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("en-GH", {
    dateStyle: "medium",
    timeZone: "Africa/Accra",
  }).format(value);
}

function average(scores: number[]) {
  const valid = scores.filter((score) => Number.isFinite(score) && score >= 0 && score <= 100);
  return valid.length
    ? (valid.reduce((sum, score) => sum + score, 0) / valid.length).toFixed(2)
    : "—";
}
