import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import {
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  LayoutDashboard,
  Sparkles,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { AiInsightsPanel } from "@/app/analytics/ai-insights-panel";
import {
  AssessmentAverageChart,
  AttendanceDistributionChart,
  CoursePerformanceChart,
  RecentScoresChart,
  StudentScoreDistributionChart,
  StudentPerformanceDistributionChart,
  type AnalyticsChartMetric,
} from "@/app/analytics/charts";
import { WorkspaceHeader } from "@/app/workspace-header";
import {
  averageSummaries,
  classifyStudentPerformance,
  countAttendanceStatuses,
  mergeAttendanceStatusCounts,
  summarizePercentages,
  type StudentPerformanceStatus,
} from "@/lib/academic-analytics";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";

type Offering = {
  id: string;
  classId: string;
  academicYearId: string;
  course: { code: string; title: string };
  academicClass: { code: string };
  academicYear: { code: string };
  semester: { name: string };
};

type CourseSummary = {
  offering: Offering;
  activeEnrollments: number;
  attendanceStatuses: { status: string; count: number }[];
  assignmentScores: ReturnType<typeof summarizePercentages>;
  quizScores: ReturnType<typeof summarizePercentages>;
  presentationScores: ReturnType<typeof summarizePercentages>;
  hasLimitedData: boolean;
};

type StudentPerformance = {
  id: string;
  studentNumber: string;
  firstName: string;
  lastName: string;
  average: number | null;
  scoreCount: number;
  status: StudentPerformanceStatus;
};

const STUDENT_PERFORMANCE_THRESHOLD = 50;
const STUDENT_PERFORMANCE_ROW_LIMIT = 5000;
const STUDENT_PERFORMANCE_SCORE_LIMIT = 10000;

export default function AnalyticsPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#f8faf7] px-5">
          <p className="text-sm text-slate-500">Loading academic analytics...</p>
        </main>
      }
    >
      <AnalyticsContent />
    </Suspense>
  );
}

async function AnalyticsContent() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  if (user.permissions.includes("analytics.view.all")) {
    const offerings = await getStaffOfferings(user.id, true);
    const [summaries, performance] = await Promise.all([
      getCourseSummaries(offerings),
      getStudentPerformance(offerings),
    ]);
    return (
      <StaffAnalytics
        summaries={summaries}
        students={performance.students}
        performanceDataLimited={performance.isLimited}
        title="Department analytics"
      />
    );
  }
  if (user.permissions.includes("analytics.view.assigned")) {
    const offerings = await getStaffOfferings(user.id, false);
    const [summaries, performance] = await Promise.all([
      getCourseSummaries(offerings),
      getStudentPerformance(offerings),
    ]);
    return (
      <StaffAnalytics
        summaries={summaries}
        students={performance.students}
        performanceDataLimited={performance.isLimited}
        title="Teaching analytics"
      />
    );
  }
  if (
    user.roles.includes("STUDENT") &&
    user.permissions.includes("analytics.view.own")
  ) {
    return <StudentAnalytics userId={user.id} />;
  }

  return (
    <main className="mx-auto max-w-xl px-5 py-20">
      <h1 className="text-xl font-semibold">Analytics unavailable</h1>
      <p className="mt-2 text-sm text-slate-600">Your account does not have academic analytics access.</p>
      <Link href="/" className="mt-5 inline-flex text-sm font-semibold text-[#006b3f]">Return to dashboard</Link>
    </main>
  );
}

async function getStaffOfferings(userId: string, viewAll: boolean): Promise<Offering[]> {
  return prisma.courseOffering.findMany({
    where: {
      course: { isActive: true },
      academicClass: { isActive: true },
      ...(viewAll ? {} : { staff: { some: { userId } } }),
    },
    select: {
      id: true,
      classId: true,
      academicYearId: true,
      course: { select: { code: true, title: true } },
      academicClass: { select: { code: true } },
      academicYear: { select: { code: true } },
      semester: { select: { name: true } },
    },
    orderBy: [{ academicYear: { startsAt: "desc" } }, { course: { code: "asc" } }],
    take: 200,
  });
}

async function getStudentPerformance(offerings: Offering[]) {
  const offeringIds = offerings.map(({ id }) => id);
  if (!offeringIds.length) return { students: [] as StudentPerformance[], isLimited: false };

  const enrollmentScope = [...new Map(
    offerings.map(({ classId, academicYearId }) => [
      `${classId}:${academicYearId}`,
      { classId, academicYearId },
    ]),
  ).values()];
  const enrollments = await prisma.classEnrollment.findMany({
    where: { isActive: true, OR: enrollmentScope },
    select: {
      studentId: true,
      classId: true,
      academicYearId: true,
      student: {
        select: {
          id: true,
          studentNumber: true,
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              status: true,
            },
          },
        },
      },
    },
    orderBy: { studentId: "asc" },
    take: STUDENT_PERFORMANCE_ROW_LIMIT,
  });

  const studentById = new Map<string, {
    id: string;
    studentNumber: string;
    firstName: string;
    lastName: string;
    userId: string;
  }>();
  const studentIdByUserId = new Map<string, string>();
  const offeringsByClassYear = new Map<string, string[]>();
  for (const offering of offerings) {
    const key = `${offering.classId}:${offering.academicYearId}`;
    const ids = offeringsByClassYear.get(key) ?? [];
    ids.push(offering.id);
    offeringsByClassYear.set(key, ids);
  }
  const offeringIdsByStudent = new Map<string, Set<string>>();
  for (const enrollment of enrollments) {
    const { student } = enrollment;
    if (student.user.status !== "ACTIVE") continue;
    if (!studentById.has(student.id)) {
      studentById.set(student.id, {
        id: student.id,
        studentNumber: student.studentNumber,
        firstName: student.user.firstName,
        lastName: student.user.lastName,
        userId: student.user.id,
      });
      studentIdByUserId.set(student.user.id, student.id);
    }
    const classYearKey = `${enrollment.classId}:${enrollment.academicYearId}`;
    const studentOfferingIds = offeringIdsByStudent.get(student.id) ?? new Set<string>();
    for (const offeringId of offeringsByClassYear.get(classYearKey) ?? []) {
      studentOfferingIds.add(offeringId);
    }
    offeringIdsByStudent.set(student.id, studentOfferingIds);
  }

  const activeStudents = [...studentById.values()];
  if (!activeStudents.length) {
    return {
      students: [] as StudentPerformance[],
      isLimited: enrollments.length === STUDENT_PERFORMANCE_ROW_LIMIT,
    };
  }

  const studentIds = activeStudents.map(({ id }) => id);
  const userIds = activeStudents.map(({ userId }) => userId);
  const [assignmentSubmissions, quizResults, presentationGrades] = await Promise.all([
    prisma.assignmentSubmission.findMany({
      where: {
        studentId: { in: studentIds },
        status: { in: ["GRADED", "RETURNED"] },
        assignment: {
          courseOfferingId: { in: offeringIds },
          publishedAt: { not: null },
        },
      },
      select: {
        studentId: true,
        assignment: {
          select: { maxScore: true, courseOfferingId: true },
        },
        feedback: {
          select: { score: true },
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
      orderBy: { updatedAt: "desc" },
      take: STUDENT_PERFORMANCE_SCORE_LIMIT,
    }),
    prisma.quizResult.findMany({
      where: {
        manualReviewCount: 0,
        quizSession: {
          userId: { in: userIds },
          status: "COMPLETED",
          quiz: {
            courseOfferingId: { in: offeringIds },
            status: { in: ["PUBLISHED", "CLOSED", "ARCHIVED"] },
          },
        },
      },
      select: {
        percentage: true,
        quizSession: {
          select: {
            userId: true,
            quiz: { select: { courseOfferingId: true } },
          },
        },
      },
      orderBy: { completedAt: "desc" },
      take: STUDENT_PERFORMANCE_SCORE_LIMIT,
    }),
    prisma.presentationGrade.findMany({
      where: {
        entry: {
          assessment: { courseOfferingId: { in: offeringIds } },
          participants: { some: { studentId: { in: studentIds } } },
        },
      },
      select: {
        score: true,
        entry: {
          select: {
            assessment: { select: { courseOfferingId: true } },
            participants: { select: { studentId: true } },
          },
        },
      },
      orderBy: { gradedAt: "desc" },
      take: STUDENT_PERFORMANCE_SCORE_LIMIT,
    }),
  ]);

  const scoresByStudent = new Map(studentIds.map((id) => [id, [] as number[]]));
  for (const submission of assignmentSubmissions) {
    const score = submission.feedback[0]?.score;
    if (score === null || score === undefined || submission.assignment.maxScore <= 0) continue;
    if (!offeringIdsByStudent.get(submission.studentId)?.has(submission.assignment.courseOfferingId)) continue;
    scoresByStudent.get(submission.studentId)?.push(
      (score / submission.assignment.maxScore) * 100,
    );
  }
  for (const result of quizResults) {
    const studentId = studentIdByUserId.get(result.quizSession.userId);
    if (
      studentId &&
      offeringIdsByStudent.get(studentId)?.has(result.quizSession.quiz.courseOfferingId)
    ) {
      scoresByStudent.get(studentId)?.push(result.percentage);
    }
  }
  for (const grade of presentationGrades) {
    for (const { studentId } of grade.entry.participants) {
      if (
        studentById.has(studentId) &&
        offeringIdsByStudent.get(studentId)?.has(grade.entry.assessment.courseOfferingId)
      ) {
        scoresByStudent.get(studentId)?.push(grade.score);
      }
    }
  }

  const isLimited =
    enrollments.length === STUDENT_PERFORMANCE_ROW_LIMIT ||
    assignmentSubmissions.length === STUDENT_PERFORMANCE_SCORE_LIMIT ||
    quizResults.length === STUDENT_PERFORMANCE_SCORE_LIMIT ||
    presentationGrades.length === STUDENT_PERFORMANCE_SCORE_LIMIT;
  const statusOrder: Record<StudentPerformanceStatus, number> = {
    needs_attention: 0,
    review_data: 1,
    insufficient_data: 2,
    on_track: 3,
  };
  const students = activeStudents.map((student) => {
    const summary = summarizePercentages(scoresByStudent.get(student.id) ?? []);
    return {
      id: student.id,
      studentNumber: student.studentNumber,
      firstName: student.firstName,
      lastName: student.lastName,
      average: summary.average,
      scoreCount: summary.count,
      status: isLimited
        ? "review_data" as const
        : classifyStudentPerformance(summary.average, STUDENT_PERFORMANCE_THRESHOLD),
    };
  }).sort((left, right) =>
    statusOrder[left.status] - statusOrder[right.status] ||
    (left.average ?? Number.POSITIVE_INFINITY) - (right.average ?? Number.POSITIVE_INFINITY) ||
    left.lastName.localeCompare(right.lastName) ||
    left.firstName.localeCompare(right.firstName),
  );

  return { students, isLimited };
}

async function getCourseSummaries(
  offerings: Offering[],
  studentId?: string,
  userId?: string,
) {
  const offeringIds = offerings.map(({ id }) => id);
  if (!offeringIds.length) return [];

  const offeringEnrollmentScope = offerings.map(({ classId, academicYearId }) => ({
    classId,
    academicYearId,
  }));
  const [enrollments, attendance, assignmentSubmissions, quizResults, presentationGrades] =
    await Promise.all([
      studentId
        ? Promise.resolve([])
        : prisma.classEnrollment.groupBy({
            by: ["classId", "academicYearId"],
            where: { isActive: true, OR: offeringEnrollmentScope },
            _count: { _all: true },
          }),
      prisma.attendanceRecord.findMany({
        where: {
          session: { courseOfferingId: { in: offeringIds } },
          ...(studentId ? { studentId } : {}),
        },
        select: {
          status: true,
          session: { select: { courseOfferingId: true } },
        },
        orderBy: { markedAt: "desc" },
        take: 10000,
      }),
      prisma.assignmentSubmission.findMany({
        where: {
          status: { in: ["GRADED", "RETURNED"] },
          ...(studentId ? { studentId } : {}),
          assignment: {
            courseOfferingId: { in: offeringIds },
            publishedAt: { not: null },
          },
        },
        select: {
          assignment: {
            select: {
              maxScore: true,
              courseOfferingId: true,
            },
          },
          feedback: {
            select: { score: true },
            orderBy: { createdAt: "desc" },
            take: 1,
          },
        },
        orderBy: { updatedAt: "desc" },
        take: 5000,
      }),
      prisma.quizResult.findMany({
        where: {
          manualReviewCount: 0,
          quizSession: {
            status: "COMPLETED",
            ...(userId ? { userId } : {}),
            quiz: {
              courseOfferingId: { in: offeringIds },
              status: { in: ["PUBLISHED", "CLOSED", "ARCHIVED"] },
              ...(studentId ? { showFinalScore: true } : {}),
            },
          },
        },
        select: {
          percentage: true,
          quizSession: {
            select: { quiz: { select: { courseOfferingId: true } } },
          },
        },
        orderBy: { completedAt: "desc" },
        take: 5000,
      }),
      prisma.presentationGrade.findMany({
        where: {
          entry: {
            assessment: {
              courseOfferingId: { in: offeringIds },
              ...(studentId ? { resultsPublishedAt: { not: null } } : {}),
            },
            ...(studentId
              ? { participants: { some: { studentId } } }
              : {}),
          },
        },
        select: {
          score: true,
          entry: {
            select: { assessment: { select: { courseOfferingId: true } } },
          },
        },
        orderBy: { gradedAt: "desc" },
        take: 5000,
      }),
    ]);

  const countsByOffering = new Map(
    (enrollments as {
      classId: string;
      academicYearId: string;
      _count: { _all: number };
    }[]).map((item) => [
      `${item.classId}:${item.academicYearId}`,
      item._count._all,
    ]),
  );
  const hasLimitedData =
    attendance.length === 10000 ||
    assignmentSubmissions.length === 5000 ||
    quizResults.length === 5000 ||
    presentationGrades.length === 5000;
  const statusesByOffering = new Map<string, string[]>();
  const assignmentPercentages = new Map<string, number[]>();
  const quizPercentages = new Map<string, number[]>();
  const presentationPercentages = new Map<string, number[]>();

  for (const record of attendance) {
    const offeringId = record.session.courseOfferingId;
    const statuses = statusesByOffering.get(offeringId) ?? [];
    statuses.push(record.status);
    statusesByOffering.set(offeringId, statuses);
  }
  for (const submission of assignmentSubmissions) {
    const score = submission.feedback[0]?.score;
    if (score === null || score === undefined || submission.assignment.maxScore <= 0) continue;
    const values = assignmentPercentages.get(submission.assignment.courseOfferingId) ?? [];
    values.push((score / submission.assignment.maxScore) * 100);
    assignmentPercentages.set(submission.assignment.courseOfferingId, values);
  }
  for (const result of quizResults) {
    const offeringId = result.quizSession.quiz.courseOfferingId;
    const values = quizPercentages.get(offeringId) ?? [];
    values.push(result.percentage);
    quizPercentages.set(offeringId, values);
  }
  for (const grade of presentationGrades) {
    const offeringId = grade.entry.assessment.courseOfferingId;
    const values = presentationPercentages.get(offeringId) ?? [];
    values.push(grade.score);
    presentationPercentages.set(offeringId, values);
  }

  return offerings.map((offering) => ({
    offering,
    activeEnrollments: studentId
      ? 1
      : countsByOffering.get(`${offering.classId}:${offering.academicYearId}`) ?? 0,
    attendanceStatuses: countAttendanceStatuses(
      statusesByOffering.get(offering.id) ?? [],
    ),
    assignmentScores: summarizePercentages(
      assignmentPercentages.get(offering.id) ?? [],
    ),
    quizScores: summarizePercentages(quizPercentages.get(offering.id) ?? []),
    presentationScores: summarizePercentages(
      presentationPercentages.get(offering.id) ?? [],
    ),
    hasLimitedData,
  }));
}

async function StudentAnalytics({ userId }: { userId: string }) {
  const student = await prisma.student.findFirst({
    where: {
      userId,
      user: {
        status: "ACTIVE",
        userRoles: { some: { role: { name: "STUDENT" } } },
      },
    },
    select: {
      id: true,
      studentNumber: true,
      enrollments: {
        where: { isActive: true },
        select: { classId: true, academicYearId: true },
      },
    },
  });
  if (!student) {
    return (
      <AnalyticsShell subtitle="My academic analytics">
        <EmptyState>An active student profile is required to view personal analytics.</EmptyState>
      </AnalyticsShell>
    );
  }
  const offerings = student.enrollments.length
    ? await prisma.courseOffering.findMany({
        where: {
          OR: student.enrollments.map(({ classId, academicYearId }) => ({
            classId,
            academicYearId,
          })),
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
        },
        orderBy: [{ academicYear: { startsAt: "desc" } }, { course: { code: "asc" } }],
        take: 200,
      })
    : [];
  const summaries = await getCourseSummaries(offerings, student.id, userId);
  const attendanceTotals = mergeAttendanceStatusCounts(
    summaries.map(({ attendanceStatuses }) => attendanceStatuses),
  );
  const assignmentTotal = averageSummaries(summaries.map(({ assignmentScores }) => assignmentScores));
  const quizTotal = averageSummaries(summaries.map(({ quizScores }) => quizScores));
  const presentationTotal = averageSummaries(summaries.map(({ presentationScores }) => presentationScores));
  const recent = await getRecentStudentScores(student.id, userId, offerings.map(({ id }) => id));

  return (
    <AnalyticsShell subtitle={`My analytics · ${student.studentNumber}`}>
      <h1 className="mt-7 text-2xl font-semibold">My academic progress</h1>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        A descriptive summary of your active enrolled courses and results visible to you.
      </p>
      <p className="mt-3 rounded-lg border border-blue-100 bg-blue-50 p-3 text-sm leading-6 text-blue-900">
        Averages use only recorded, valid scores. Unsubmitted work and unpublished presentation grades are not counted as zero. Quiz scores appear only when the quiz permits final-score visibility. Attendance counts are actual recorded statuses; unmarked sessions are not treated as absences. Excused, pending-verification, and manual-override statuses are shown separately rather than converted to a rate.
      </p>
      {summaries.some((item) => item.hasLimitedData) ? (
        <p role="status" className="mt-3 text-sm text-amber-800">
          One or more analytics data sets reached the query limit; the displayed results may be incomplete.
        </p>
      ) : null}
      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Enrolled courses" value={summaries.length} />
        <StatCard label="Assignment average" value={formatAverage(assignmentTotal)} detail={`${assignmentTotal.count} graded submissions`} />
        <StatCard label="Visible quiz average" value={formatAverage(quizTotal)} detail={`${quizTotal.count} completed attempts`} />
        <StatCard label="Published presentation average" value={formatAverage(presentationTotal)} detail={`${presentationTotal.count} graded entries`} />
      </div>
      <div className="mt-7 grid gap-4 lg:grid-cols-2">
        <AssessmentAverageChart
          metrics={[
            { label: "Assignments", summary: assignmentTotal, color: "#006b3f" },
            { label: "Visible quizzes", summary: quizTotal, color: "#d6ad2b" },
            { label: "Published presentations", summary: presentationTotal, color: "#2563eb" },
          ]}
        />
        <AttendanceDistributionChart statuses={attendanceTotals} />
      </div>
      <CoursePerformanceChart
        rows={summaries.map((summary) => ({
          id: summary.offering.id,
          label: `${summary.offering.course.code} · ${summary.offering.course.title}`,
          detail: `${summary.offering.academicClass.code} · ${summary.offering.academicYear.code} · ${summary.offering.semester.name}`,
          metrics: courseMetrics(summary),
        }))}
      />
      <CourseTable summaries={summaries} studentView />
      <section className="mt-8">
        <RecentScoresChart
          results={recent.map((item) => ({
            id: item.id,
            label: `${item.title} (${item.kind})`,
            courseCode: item.courseCode,
            percentage: item.percentage,
          }))}
        />
        {recent.length ? (
          <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr><th className="px-4 py-3">Assessment</th><th className="px-4 py-3">Course</th><th className="px-4 py-3">Score</th><th className="px-4 py-3">Date</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recent.map((item) => (
                  <tr key={item.id}>
                    <td className="px-4 py-3">{item.title} <span className="text-xs text-slate-500">({item.kind})</span></td>
                    <td className="px-4 py-3">{item.courseCode}</td>
                    <td className="px-4 py-3">{item.percentage.toFixed(2)}%</td>
                    <td className="px-4 py-3">{formatDate(item.date)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
    </AnalyticsShell>
  );
}

async function getRecentStudentScores(
  studentId: string,
  userId: string,
  offeringIds: string[],
) {
  if (!offeringIds.length) return [];
  const [assignmentGrades, quizResults, presentationGrades] = await Promise.all([
    prisma.assignmentSubmission.findMany({
      where: {
        studentId,
        status: { in: ["GRADED", "RETURNED"] },
        assignment: {
          courseOfferingId: { in: offeringIds },
          publishedAt: { not: null },
        },
      },
      select: {
        id: true,
        assignment: {
          select: {
            title: true,
            maxScore: true,
            courseOffering: { select: { course: { select: { code: true } } } },
          },
        },
        feedback: {
          select: { score: true, createdAt: true },
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
      orderBy: { updatedAt: "desc" },
      take: 50,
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
        id: true,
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
    prisma.presentationGrade.findMany({
      where: {
        entry: {
          assessment: {
            courseOfferingId: { in: offeringIds },
            resultsPublishedAt: { not: null },
          },
          participants: { some: { studentId } },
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
  ]);
  return [
    ...assignmentGrades.flatMap((item) => {
      const score = item.feedback[0]?.score;
      if (score === null || score === undefined || item.assignment.maxScore <= 0) return [];
      return [{
        id: `assignment-${item.id}`,
        kind: "assignment",
        title: item.assignment.title,
        courseCode: item.assignment.courseOffering.course.code,
        percentage: (score / item.assignment.maxScore) * 100,
        date: item.feedback[0].createdAt,
      }];
    }),
    ...quizResults.map((item) => ({
      id: `quiz-${item.id}`,
      kind: "quiz",
      title: item.quizSession.quiz.title,
      courseCode: item.quizSession.quiz.courseOffering.course.code,
      percentage: item.percentage,
      date: item.completedAt,
    })),
    ...presentationGrades.map((item) => ({
      id: `presentation-${item.id}`,
      kind: "presentation",
      title: `${item.entry.assessment.title}: ${item.entry.title}`,
      courseCode: item.entry.assessment.courseOffering.course.code,
      percentage: item.score,
      date: item.gradedAt,
    })),
  ]
    .filter((item) => Number.isFinite(item.percentage) && item.percentage >= 0 && item.percentage <= 100)
    .sort((left, right) => right.date.getTime() - left.date.getTime())
    .slice(0, 20);
}

function StaffAnalytics({
  summaries,
  students,
  performanceDataLimited,
  title,
}: {
  summaries: CourseSummary[];
  students: StudentPerformance[];
  performanceDataLimited: boolean;
  title: string;
}) {
  const assignments = averageSummaries(summaries.map(({ assignmentScores }) => assignmentScores));
  const quizzes = averageSummaries(summaries.map(({ quizScores }) => quizScores));
  const presentations = averageSummaries(summaries.map(({ presentationScores }) => presentationScores));
  const enrollmentTotal = summaries.reduce((sum, item) => sum + item.activeEnrollments, 0);
  const attendanceTotals = mergeAttendanceStatusCounts(
    summaries.map(({ attendanceStatuses }) => attendanceStatuses),
  );
  const performanceStatusCounts = (
    ["needs_attention", "on_track", "insufficient_data", "review_data"] as const
  ).map((status) => ({
    status,
    count: students.filter((student) => student.status === status).length,
  }));
  const overallAverage = averageSummaries([assignments, quizzes, presentations]);
  const studentsWithScores = students.filter((student) => student.scoreCount > 0).length;
  const needsAttentionCount = performanceStatusCounts.find(
    ({ status }) => status === "needs_attention",
  )?.count ?? 0;
  const attendanceMarkCount = attendanceTotals.reduce((sum, item) => sum + item.count, 0);
  const scoreDistribution = students.flatMap(({ average }) =>
    average === null ? [] : [average],
  );
  const academicSessions = [...new Set(
    summaries.map(({ offering }) => offering.academicYear.code),
  )];
  return (
    <AnalyticsShell subtitle={title}>
      <div className="mt-6 grid items-start gap-5 lg:grid-cols-[210px_minmax(0,1fr)]">
        <AnalyticsSectionNav />
        <div className="min-w-0 space-y-5">
          <section
            id="overview"
            className="scroll-mt-24 overflow-hidden rounded-2xl bg-gradient-to-r from-blue-800 via-blue-700 to-cyan-700 px-5 py-6 text-white shadow-lg sm:px-7 sm:py-8"
          >
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-100">
              Academic analytics · {title}
            </p>
            <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                  Student Performance Dashboard
                </h1>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-blue-50">
                  Clear, descriptive insights from recorded course results and attendance.
                  {title === "Department analytics"
                    ? " Department-wide active offerings."
                    : " Only your assigned active offerings."}
                </p>
              </div>
              <p className="rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-sm font-semibold">
                Academic session: {academicSessions.length === 1
                  ? academicSessions[0]
                  : academicSessions.length
                    ? `${academicSessions.length} sessions`
                    : "No active sessions"}
              </p>
            </div>
          </section>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <DashboardMetricCard
              label="Active course enrolments"
              value={enrollmentTotal}
              detail={`${summaries.length} course offerings`}
              icon={Users}
              color="blue"
            />
            <DashboardMetricCard
              label="Students with scores"
              value={studentsWithScores}
              detail={performanceDataLimited ? "Partial sample" : "Unique active students"}
              icon={ClipboardCheck}
              color="teal"
            />
            <DashboardMetricCard
              label="Needs attention"
              value={performanceDataLimited ? "Review" : needsAttentionCount}
              detail={`Average below ${STUDENT_PERFORMANCE_THRESHOLD}%`}
              icon={Users}
              color="amber"
            />
            <DashboardMetricCard
              label="Average score"
              value={formatAverage(overallAverage)}
              detail={`${overallAverage.count} valid scores`}
              icon={BookOpen}
              color="indigo"
            />
            <DashboardMetricCard
              label="Attendance records"
              value={attendanceMarkCount}
              detail="Recorded marks only"
              icon={CalendarDays}
              color="cyan"
            />
          </div>

          {summaries.some((item) => item.hasLimitedData) ? (
            <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              One or more analytics data sets reached the query limit; displayed results may be incomplete.
            </p>
          ) : null}
          {performanceDataLimited ? (
            <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-900">
              Student performance data reached a query limit. Performance classifications are marked “Review data” rather than treated as complete.
            </p>
          ) : null}
          <p className="rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm leading-6 text-blue-950">
            Student status uses valid recorded assessment scores only: on track at {STUDENT_PERFORMANCE_THRESHOLD}% or higher, needs attention below it, and insufficient data when scores are unavailable. Attendance is shown separately and does not affect performance status. Unmarked sessions are not inferred as absences; these indicators are descriptive, not predictions.
          </p>

          {summaries.length ? (
            <>
              <section id="students" className="scroll-mt-24 grid gap-4 xl:grid-cols-2">
                <StudentScoreDistributionChart
                  scores={performanceDataLimited ? [] : scoreDistribution}
                />
                <StudentPerformanceDistributionChart
                  counts={performanceStatusCounts}
                  threshold={STUDENT_PERFORMANCE_THRESHOLD}
                />
              </section>
              <div className="scroll-mt-24">
                <StudentPerformanceTable
                  students={students}
                  threshold={STUDENT_PERFORMANCE_THRESHOLD}
                />
              </div>
              <section id="performance" className="scroll-mt-24 grid gap-4 xl:grid-cols-2">
                <AssessmentAverageChart
                  metrics={[
                    { label: "Assignments", summary: assignments, color: "#2563eb" },
                    { label: "Quizzes", summary: quizzes, color: "#0891b2" },
                    { label: "Presentations", summary: presentations, color: "#7c3aed" },
                  ]}
                />
                <div id="attendance" className="scroll-mt-24">
                  <AttendanceDistributionChart statuses={attendanceTotals} />
                </div>
              </section>
              <section id="courses" className="scroll-mt-24 space-y-5">
                <CoursePerformanceChart
                  rows={summaries.map((summary) => ({
                    id: summary.offering.id,
                    label: `${summary.offering.course.code} · ${summary.offering.course.title}`,
                    detail: `${summary.offering.academicClass.code} · ${summary.offering.academicYear.code} · ${summary.offering.semester.name}`,
                    metrics: courseMetrics(summary),
                  }))}
                />
                <CourseTable summaries={summaries} />
              </section>
            </>
          ) : (
            <EmptyState>No active course offerings are available in your analytics scope.</EmptyState>
          )}

          {summaries.some((item) =>
            item.assignmentScores.invalidCount + item.quizScores.invalidCount + item.presentationScores.invalidCount > 0,
          ) ? (
            <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              Some stored scores were outside the valid 0–100 percentage range and were excluded.
            </p>
          ) : null}

          <div id="ai-insights" className="scroll-mt-24">
            <AiInsightsPanel
              offerings={summaries.map(({ offering }) => ({
                id: offering.id,
                course: offering.course,
                academicClass: offering.academicClass,
              }))}
            />
          </div>
        </div>
      </div>
    </AnalyticsShell>
  );
}

function CourseTable({
  summaries,
  studentView = false,
}: {
  summaries: CourseSummary[];
  studentView?: boolean;
}) {
  if (!summaries.length) return <EmptyState>No active course offerings are available.</EmptyState>;
  return (
    <section className="mt-7" aria-labelledby="course-analytics-heading">
      <h2 id="course-analytics-heading" className="text-lg font-semibold">Course summaries</h2>
      <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Course</th>
              {!studentView ? <th className="px-4 py-3">Active enrolments</th> : null}
              <th className="px-4 py-3">Attendance records</th>
              <th className="px-4 py-3">Assignment average</th>
              <th className="px-4 py-3">Quiz average</th>
              <th className="px-4 py-3">Presentation average</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {summaries.map((item) => (
              <tr key={item.offering.id} className="align-top">
                <td className="px-4 py-3">
                  <p className="font-medium">{item.offering.course.code} · {item.offering.course.title}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {item.offering.academicClass.code} · {item.offering.academicYear.code} · {item.offering.semester.name}
                  </p>
                </td>
                {!studentView ? <td className="px-4 py-3">{item.activeEnrollments}</td> : null}
                <td className="px-4 py-3">{formatAttendance(item.attendanceStatuses)}</td>
                <td className="px-4 py-3">{formatAverage(item.assignmentScores)} <span className="text-xs text-slate-500">({item.assignmentScores.count})</span></td>
                <td className="px-4 py-3">{formatAverage(item.quizScores)} <span className="text-xs text-slate-500">({item.quizScores.count})</span></td>
                <td className="px-4 py-3">{formatAverage(item.presentationScores)} <span className="text-xs text-slate-500">({item.presentationScores.count})</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function StudentPerformanceTable({
  students,
  threshold,
}: {
  students: StudentPerformance[];
  threshold: number;
}) {
  const visibleStudents = students.slice(0, 100);
  if (!students.length) {
    return (
      <section className="mt-7" aria-labelledby="student-performance-heading">
        <h2 id="student-performance-heading" className="text-lg font-semibold">Student performance</h2>
        <EmptyState>No active students are enrolled in the course offerings in your analytics scope.</EmptyState>
      </section>
    );
  }

  const statusAppearance: Record<StudentPerformanceStatus, string> = {
    on_track: "bg-emerald-50 text-emerald-800",
    needs_attention: "bg-red-50 text-red-800",
    insufficient_data: "bg-slate-100 text-slate-700",
    review_data: "bg-amber-50 text-amber-900",
  };
  const statusLabels: Record<StudentPerformanceStatus, string> = {
    on_track: "On track",
    needs_attention: "Needs attention",
    insufficient_data: "Insufficient data",
    review_data: "Review data",
  };

  return (
    <section className="mt-7" aria-labelledby="student-performance-heading">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="student-performance-heading" className="text-lg font-semibold">Student performance</h2>
          <p className="mt-1 text-sm text-slate-600">
            Sorted with students needing attention first. Each recorded valid score contributes equally.
          </p>
        </div>
        <p className="text-xs text-slate-500">
          Showing {visibleStudents.length} of {students.length} active students
        </p>
      </div>
      <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Student</th>
              <th className="px-4 py-3">Recorded score average</th>
              <th className="px-4 py-3">Scores</th>
              <th className="px-4 py-3">Performance status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visibleStudents.map((student) => (
              <tr key={student.id}>
                <td className="px-4 py-3">
                  <p className="font-medium text-slate-800">{student.firstName} {student.lastName}</p>
                  <p className="mt-0.5 text-xs text-slate-500">{student.studentNumber}</p>
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <span className="w-20 shrink-0 font-semibold tabular-nums text-slate-800">
                      {student.average === null ? "—" : `${student.average.toFixed(2)}%`}
                      {student.status === "review_data" ? " partial" : ""}
                    </span>
                    <div
                      className="h-2 min-w-20 flex-1 overflow-hidden rounded-full bg-slate-100"
                      role="img"
                      aria-label={student.average === null
                        ? "No recorded valid assessment scores"
                        : `Average ${student.average.toFixed(2)} percent`}
                    >
                      {student.average !== null ? (
                        <div
                          className={`h-full rounded-full ${student.average >= threshold ? "bg-[#006b3f]" : "bg-[#b42318]"}`}
                          style={{ width: `${Math.min(100, Math.max(0, student.average))}%` }}
                        />
                      ) : null}
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3 tabular-nums">{student.scoreCount}</td>
                <td className="px-4 py-3">
                  <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusAppearance[student.status]}`}>
                    {statusLabels[student.status]}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function AnalyticsSectionNav() {
  const sections: { href: string; label: string; icon: LucideIcon }[] = [
    { href: "#overview", label: "Overview", icon: LayoutDashboard },
    { href: "#students", label: "Students", icon: Users },
    { href: "#performance", label: "Performance", icon: ClipboardCheck },
    { href: "#attendance", label: "Attendance", icon: CalendarDays },
    { href: "#courses", label: "Course analysis", icon: BookOpen },
    { href: "#ai-insights", label: "AI insights", icon: Sparkles },
  ];

  return (
    <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-3 shadow-sm lg:sticky lg:top-5">
      <p className="px-3 py-2 text-xs font-bold uppercase tracking-[0.14em] text-slate-400">
        Dashboard
      </p>
      <nav aria-label="Analytics dashboard sections" className="dashboard-sidebar-nav flex gap-1 overflow-x-auto lg:block">
        {sections.map(({ href, label, icon: Icon }, index) => (
          <a
            key={href}
            href={href}
            aria-current={index === 0 ? "location" : undefined}
            className={`inline-flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold transition lg:flex ${
              index === 0
                ? "bg-blue-700 text-white shadow-sm hover:bg-blue-800"
                : "text-slate-600 hover:bg-blue-50 hover:text-blue-800"
            }`}
          >
            <Icon size={16} aria-hidden="true" />
            {label}
          </a>
        ))}
        <Link
          href="/reports"
          className="inline-flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-blue-50 hover:text-blue-800 lg:flex"
        >
          <ClipboardCheck size={16} aria-hidden="true" />
          Reports
        </Link>
      </nav>
    </aside>
  );
}

function DashboardMetricCard({
  label,
  value,
  detail,
  icon: Icon,
  color,
}: {
  label: string;
  value: number | string;
  detail: string;
  icon: LucideIcon;
  color: "blue" | "teal" | "amber" | "indigo" | "cyan";
}) {
  const colors = {
    blue: "from-blue-700 to-blue-600",
    teal: "from-teal-700 to-teal-500",
    amber: "from-amber-600 to-orange-500",
    indigo: "from-indigo-700 to-indigo-500",
    cyan: "from-cyan-700 to-cyan-500",
  };

  return (
    <article className={`min-w-0 rounded-2xl bg-gradient-to-br ${colors[color]} p-4 text-white shadow-sm`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-semibold leading-5 text-white/85">{label}</p>
        <Icon size={19} className="shrink-0 text-white/85" aria-hidden="true" />
      </div>
      <p className="mt-3 text-2xl font-bold tabular-nums tracking-tight">{value}</p>
      <p className="mt-1 text-[11px] leading-4 text-white/75">{detail}</p>
    </article>
  );
}

function AnalyticsShell({
  subtitle,
  children,
}: {
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <main className="workspace-page mx-auto min-h-screen max-w-6xl px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
      <WorkspaceHeader subtitle={subtitle} />
      {children}
    </main>
  );
}

function StatCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: number | string;
  detail?: string;
}) {
  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p>
      {detail ? <p className="mt-1 text-xs text-slate-500">{detail}</p> : null}
    </article>
  );
}

function EmptyState({ children }: { children: React.ReactNode }) {
  return <p className="mt-4 rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">{children}</p>;
}

function formatAverage(summary: ReturnType<typeof summarizePercentages>) {
  return summary.average === null ? "—" : `${summary.average.toFixed(2)}%`;
}

function courseMetrics(summary: CourseSummary): AnalyticsChartMetric[] {
  return [
    { label: "Assignments", summary: summary.assignmentScores, color: "#006b3f" },
    { label: "Quizzes", summary: summary.quizScores, color: "#d6ad2b" },
    { label: "Presentations", summary: summary.presentationScores, color: "#2563eb" },
  ];
}

function formatAttendance(statuses: { status: string; count: number }[]) {
  if (!statuses.length) return "No marks";
  return statuses.map(({ status, count }) => `${status.replaceAll("_", " ").toLowerCase()} ${count}`).join(" · ");
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("en-GH", {
    dateStyle: "medium",
    timeZone: "Africa/Accra",
  }).format(value);
}
