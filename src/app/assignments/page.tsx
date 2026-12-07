import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import {
  CreateAssignmentForm,
  GradeSubmissionForm,
  PublishAssignmentButton,
  StudentSubmissionForm,
} from "@/app/assignments/forms";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { WorkspaceHeader as WorkspaceNavigationHeader } from "@/app/workspace-header";
import { PageSkeleton } from "@/components/ui/workspace-skeleton";

export default function AssignmentsPage() {
  return (
    <Suspense fallback={<AssignmentsLoading />}>
      <AssignmentsContent />
    </Suspense>
  );
}

async function AssignmentsContent() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  const canManage =
    user.permissions.includes("assignments.manage") ||
    user.permissions.includes("assignments.manage.assigned");
  const canSubmit = user.permissions.includes("assignments.submit.own");

  if (canManage) {
    return (
      <StaffAssignments
        userId={user.id}
        manageAll={user.permissions.includes("assignments.manage")}
      />
    );
  }

  if (canSubmit) {
    return <StudentAssignments userId={user.id} />;
  }

  return (
    <main className="mx-auto max-w-xl px-5 py-20">
      <h1 className="text-xl font-semibold">Assignments unavailable</h1>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        Your account does not have assignment access. Ask an administrator if
        you need this feature.
      </p>
      <Link href="/" className="mt-5 inline-flex text-sm font-semibold text-blue-800">
        Return to overview
      </Link>
    </main>
  );
}

async function StaffAssignments({
  userId,
  manageAll,
}: {
  userId: string;
  manageAll: boolean;
}) {
  const offerings = await prisma.courseOffering.findMany({
    where: {
      course: { isActive: true },
      academicClass: { isActive: true },
      ...(manageAll ? {} : { staff: { some: { userId } } }),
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
  });
  const offeringIds = offerings.map(({ id }) => id);
  const assignments = offeringIds.length
    ? await prisma.assignment.findMany({
        where: { courseOfferingId: { in: offeringIds } },
        select: {
          id: true,
          title: true,
          instructions: true,
          maxScore: true,
          publishedAt: true,
          dueAt: true,
          createdAt: true,
          courseOffering: {
            select: {
              course: { select: { code: true, title: true } },
              academicClass: { select: { code: true } },
              academicYear: { select: { code: true } },
              semester: { select: { name: true } },
            },
          },
          submissions: {
            where: { status: { in: ["SUBMITTED", "LATE", "GRADED", "RETURNED"] } },
            select: {
              id: true,
              status: true,
              content: true,
              fileName: true,
              fileUrl: true,
              submittedAt: true,
              student: {
                select: {
                  studentNumber: true,
                  user: { select: { firstName: true, lastName: true } },
                },
              },
              feedback: {
                select: {
                  score: true,
                  comments: true,
                  createdAt: true,
                  grader: { select: { firstName: true, lastName: true } },
                },
                orderBy: { createdAt: "desc" },
                take: 1,
              },
            },
            orderBy: [{ submittedAt: "asc" }],
            take: 200,
          },
        },
        orderBy: [{ createdAt: "desc" }],
        take: 50,
      })
    : [];

  const publishedCount = assignments.filter(
    (assignment) => Boolean(assignment.publishedAt),
  ).length;
  const draftCount = assignments.length - publishedCount;
  const submissionCount = assignments.reduce(
    (total, assignment) => total + assignment.submissions.length,
    0,
  );
  const awaitingReviewCount = assignments.reduce(
    (total, assignment) =>
      total +
      assignment.submissions.filter(
        (submission) => !submission.feedback.length,
      ).length,
    0,
  );

  return (
    <main className="workspace-page mx-auto min-h-screen max-w-[100rem] px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
      <WorkspaceHeader subtitle="Assignment management" />
      <section className="border-b border-[var(--line)] pb-6">
        <p className="text-sm font-semibold text-[var(--brand)]">Lecturer workspace</p>
        <h1 className="mt-1 text-2xl font-bold text-[var(--ink)] sm:text-3xl">
          Assignment management
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
          Create coursework, publish instructions, review student submissions and record grades across your assigned courses.
        </p>
      </section>

      <section aria-label="Assignment overview" className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <AssignmentOverviewMetric label="Total assignments" value={assignments.length} detail="Across assigned courses" />
        <AssignmentOverviewMetric label="Published" value={publishedCount} detail="Visible to enrolled students" />
        <AssignmentOverviewMetric label="Drafts" value={draftCount} detail="Visible to staff only" />
        <AssignmentOverviewMetric label="Awaiting review" value={awaitingReviewCount} detail={`${submissionCount} total submissions received`} />
      </section>

      <div className="mt-6 grid gap-5">
        <details className="workspace-disclosure rounded-xl border border-[color:var(--line)] bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-4 text-sm font-semibold text-[var(--brand-deep)] [&::-webkit-details-marker]:hidden">
            <span>
              <span className="block">Create a new assignment</span>
              <span className="mt-0.5 block text-xs font-normal text-[var(--muted)]">Choose a course, set instructions, marks and a submission deadline</span>
            </span>
            <span className="shrink-0 rounded-lg bg-[var(--brand-tint)] px-3 py-2 text-xs font-semibold">New assignment</span>
          </summary>
          <div className="border-t border-[color:var(--line)] p-4"><CreateAssignmentForm offerings={offerings} /></div>
        </details>
        <section>
          <div className="mb-4">
            <h2 className="text-lg font-semibold text-[var(--ink)]">Assignments and submissions</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">
              Drafts are visible only to staff. Published assignments are
              visible to currently enrolled students. Text submissions and
              grading feedback are recorded in the audit log.
            </p>
          </div>
          {assignments.length ? (
            <div className="grid items-start gap-4 xl:grid-cols-2">
              {assignments.map((assignment) => (
                <article
                  key={assignment.id}
                  className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
                >
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-semibold">{assignment.title}</h2>
                        <StatusBadge
                          status={assignment.publishedAt ? "Published" : "Draft"}
                        />
                      </div>
                      <p className="mt-1 text-sm text-slate-600">
                        {assignment.courseOffering.course.code} —{" "}
                        {assignment.courseOffering.course.title}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {assignment.courseOffering.academicClass.code},{" "}
                        {assignment.courseOffering.academicYear.code},{" "}
                        {assignment.courseOffering.semester.name}
                      </p>
                      <p className="mt-2 text-xs text-slate-500">
                        Maximum score: {assignment.maxScore}
                        {assignment.dueAt
                          ? ` · Due ${formatDate(assignment.dueAt)} (Ghana time, GMT)`
                          : " · No due date"}
                      </p>
                    </div>
                    {assignment.publishedAt ? (
                      <p className="text-xs text-slate-500">
                        {assignment.submissions.length} submission
                        {assignment.submissions.length === 1 ? "" : "s"}
                      </p>
                    ) : null}
                  </div>
                  <details className="mt-4 rounded-lg border border-slate-200 bg-slate-50">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-slate-700 [&::-webkit-details-marker]:hidden">
                      <span>Assignment instructions</span>
                      <span className="text-xs font-medium text-[#006b3f]">View full brief</span>
                    </summary>
                    <div className="border-t border-slate-200 px-4 py-3">
                      <p className="whitespace-pre-wrap text-sm leading-6 text-slate-700">
                        {assignment.instructions}
                      </p>
                    </div>
                  </details>
                  {!assignment.publishedAt ? (
                    <div className="mt-4">
                      <PublishAssignmentButton assignmentId={assignment.id} />
                    </div>
                  ) : null}
                  {assignment.publishedAt ? (
                    <details className="mt-5 border-t border-slate-100 pt-4">
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-1 text-sm font-semibold text-slate-800 [&::-webkit-details-marker]:hidden">
                        <span>Student work</span>
                        <span className="rounded-full bg-[var(--brand-tint)] px-2.5 py-1 text-xs font-semibold text-[var(--brand-deep)]">
                          {assignment.submissions.length} {assignment.submissions.length === 1 ? "submission" : "submissions"}
                        </span>
                      </summary>
                      {assignment.submissions.length ? (
                        <div className="mt-3 space-y-3">
                          {assignment.submissions.map((submission) => {
                            const latestFeedback = submission.feedback[0];
                            return (
                              <div
                                key={submission.id}
                                className="rounded-lg border border-slate-200 p-4"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <p className="text-sm font-semibold">
                                      {submission.student.user.firstName}{" "}
                                      {submission.student.user.lastName}
                                    </p>
                                    <p className="text-xs text-slate-500">
                                      {submission.student.studentNumber}
                                      {submission.submittedAt
                                        ? ` · Submitted ${formatDate(submission.submittedAt)}`
                                        : ""}
                                    </p>
                                  </div>
                                  <StatusBadge status={submission.status} />
                                </div>
                                <div className="mt-3 whitespace-pre-wrap rounded bg-slate-50 p-3 text-sm leading-6 text-slate-700">
                                  {submission.content || "No response content."}
                                </div>
                                {submission.fileUrl && submission.fileName ? (
                                  <a
                                    href={`/api/private-documents/submission/${submission.id}`}
                                    className="mt-3 inline-flex text-sm font-medium text-blue-800 underline"
                                  >
                                    Download {submission.fileName}
                                  </a>
                                ) : null}
                                <GradeSubmissionForm
                                  submissionId={submission.id}
                                  maxScore={assignment.maxScore}
                                  score={latestFeedback?.score}
                                  comments={latestFeedback?.comments}
                                />
                              </div>
                            );
                          })}
                          {assignment.submissions.length >= 200 ? (
                            <p className="text-xs text-slate-500">
                              Showing the first 200 submissions.
                            </p>
                          ) : null}
                        </div>
                      ) : (
                        <p className="mt-3 rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-500">
                          No submissions have been received.
                        </p>
                      )}
                    </details>
                  ) : null}
                </article>
              ))}
            </div>
          ) : (
            <EmptyState>
              No assignments are available for your assigned course offerings.
            </EmptyState>
          )}
        </section>
      </div>
    </main>
  );
}

function AssignmentOverviewMetric({
  label,
  value,
  detail,
}: {
  label: string;
  value: number;
  detail: string;
}) {
  return (
    <article className="rounded-xl border border-[var(--line)] bg-white p-4 shadow-[0_1px_2px_rgb(20_33_26/4%)]">
      <p className="text-xs font-medium text-[var(--muted)]">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-[var(--ink)]">{value}</p>
      <p className="mt-1 text-xs text-[var(--muted)]">{detail}</p>
    </article>
  );
}

async function StudentAssignments({ userId }: { userId: string }) {
  const now = new Date();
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
        <WorkspaceHeader subtitle="Student assignments" />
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
  const activeClasses = enrollments.map(({ classId, academicYearId }) => ({
    classId,
    academicYearId,
  }));
  const assignments = activeClasses.length
    ? await prisma.assignment.findMany({
        where: {
          publishedAt: { not: null },
          courseOffering: { OR: activeClasses },
        },
        select: {
          id: true,
          title: true,
          instructions: true,
          maxScore: true,
          publishedAt: true,
          dueAt: true,
          courseOffering: {
            select: {
              classId: true,
              academicYearId: true,
              course: { select: { code: true, title: true } },
              academicClass: { select: { code: true } },
              academicYear: { select: { code: true } },
            },
          },
          submissions: {
            where: { studentId: student.id },
            select: {
              status: true,
              content: true,
              id: true,
              fileName: true,
              fileUrl: true,
              submittedAt: true,
              feedback: {
                select: {
                  score: true,
                  comments: true,
                  createdAt: true,
                  grader: { select: { firstName: true, lastName: true } },
                },
                orderBy: { createdAt: "desc" },
                take: 1,
              },
            },
            take: 1,
          },
        },
        orderBy: [{ dueAt: "asc" }, { publishedAt: "desc" }],
        take: 100,
      })
    : [];

  return (
    <main className="workspace-page mx-auto min-h-screen max-w-6xl px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
      <WorkspaceHeader subtitle={`Assignments · ${student.studentNumber}`} />
      <section className="mt-8">
        <div className="overflow-hidden rounded-2xl bg-[#073b2a] px-6 py-7 text-white shadow-sm sm:px-8">
          <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-200">Learning workspace</p>
              <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">Assignment centre</h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-emerald-50/80">
                View your coursework, submit your work and follow feedback from your lecturers.
              </p>
            </div>
            <div className="rounded-xl border border-white/15 bg-white/10 px-4 py-3 text-sm">
              <p className="text-emerald-100/70">Student ID</p>
              <p className="mt-1 font-semibold">{student.studentNumber}</p>
            </div>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-xs font-medium text-slate-500">Total assignments</p><p className="mt-2 text-2xl font-bold text-slate-900">{assignments.length}</p></div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-xs font-medium text-slate-500">Submitted</p><p className="mt-2 text-2xl font-bold text-emerald-700">{assignments.filter((item) => item.submissions[0]).length}</p></div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-xs font-medium text-slate-500">Awaiting submission</p><p className="mt-2 text-2xl font-bold text-blue-700">{assignments.filter((item) => !item.submissions[0] && (!item.dueAt || item.dueAt >= now)).length}</p></div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-xs font-medium text-slate-500">Past due</p><p className="mt-2 text-2xl font-bold text-amber-700">{assignments.filter((item) => !item.submissions[0] && item.dueAt !== null && item.dueAt < now).length}</p></div>
        </div>
        <div className="mb-5 mt-8">
          <h2 className="text-lg font-bold tracking-tight text-slate-900">Your coursework</h2>
          <p className="mt-1 text-sm text-slate-500">Only assignments for your active class and academic-year enrolments are shown. Late submissions are accepted and marked accordingly.</p>
        </div>
        {assignments.length ? (
          <div className="grid gap-5">
            {assignments.map((assignment) => {
              const submission = assignment.submissions[0];
              const feedback = submission?.feedback[0];
              const isPastDue =
                assignment.dueAt !== null && assignment.dueAt < now;
              return (
                <article
                  key={assignment.id}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-shadow hover:shadow-md"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 px-5 py-5 sm:px-7">
                    <div>
                      <h2 className="font-semibold">{assignment.title}</h2>
                      <p className="mt-1 text-sm text-slate-600">
                        {assignment.courseOffering.course.code} —{" "}
                        {assignment.courseOffering.course.title}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {assignment.courseOffering.academicClass.code},{" "}
                        {assignment.courseOffering.academicYear.code} ·
                        {" "}Maximum score: {assignment.maxScore}
                      </p>
                      <p className="mt-2 text-xs text-slate-500">
                        {assignment.dueAt
                          ? `Due ${formatDate(assignment.dueAt)} (Ghana time, GMT)`
                          : "No due date"}
                      </p>
                    </div>
                    {submission ? (
                      <StatusBadge status={submission.status} />
                    ) : isPastDue ? (
                      <StatusBadge status="Past due" />
                    ) : (
                      <StatusBadge status="Not started" />
                    )}
                  </div>
                  <div className="px-5 pb-6 sm:px-7">
                  <div className="whitespace-pre-wrap rounded-xl border border-slate-100 bg-slate-50/80 p-4 text-sm leading-7 text-slate-700">
                    {assignment.instructions}
                  </div>
                  {feedback ? (
                    <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50 p-4">
                      <p className="text-sm font-semibold text-blue-950">
                        Latest feedback
                        {feedback.score !== null
                          ? ` · ${feedback.score} / ${assignment.maxScore}`
                          : ""}
                      </p>
                      {feedback.comments ? (
                        <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-blue-900">
                          {feedback.comments}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="mt-4"><StudentSubmissionForm
                    assignmentId={assignment.id}
                    status={submission?.status}
                    content={submission?.content}
                    submissionId={submission?.id}
                    fileName={submission?.fileName}
                  /></div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <EmptyState>
            There are no published assignments for your active enrolments.
          </EmptyState>
        )}
      </section>
    </main>
  );
}

function WorkspaceHeader({ subtitle }: { subtitle: string }) {
  return <WorkspaceNavigationHeader subtitle={subtitle} />;
}

function StatusBadge({ status }: { status: string }) {
  const color =
    status === "GRADED" || status === "Published" || status === "SUBMITTED"
      ? "bg-emerald-50 text-emerald-800"
      : status === "LATE" || status === "Past due"
        ? "bg-amber-50 text-amber-800"
        : status === "Draft" || status === "DRAFT" || status === "RETURNED"
          ? "bg-slate-100 text-slate-600"
          : "bg-blue-50 text-blue-800";

  return (
    <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${color}`}>
      {status.replaceAll("_", " ")}
    </span>
  );
}

function EmptyState({ children }: { children: ReactNode }) {
  return (
    <p className="mt-3 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-500">
      {children}
    </p>
  );
}

function AssignmentsLoading() {
  return <PageSkeleton rows={5} />;
}

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("en-GH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Accra",
  }).format(date);
}
