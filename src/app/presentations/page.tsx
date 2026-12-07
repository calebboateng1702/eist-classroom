import { CalendarDays, Presentation } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import {
  PresentationAssessmentForm,
  PresentationSubmissionForm,
} from "@/app/presentations/forms";
import { WorkspaceHeader } from "@/app/workspace-header";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";

export default function PresentationsPage() {
  return (
    <Suspense fallback={<PresentationsLoading />}>
      <PresentationsContent />
    </Suspense>
  );
}

async function PresentationsContent() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const canManageAll = user.permissions.includes("presentations.manage");
  const canManageAssigned = user.permissions.includes(
    "presentations.manage.assigned",
  );
  const canViewAssigned = user.permissions.includes(
    "presentations.view.assigned",
  );
  const canGradeAssigned = user.permissions.includes(
    "presentations.grade.assigned",
  );
  const canViewStudent =
    user.permissions.includes("presentations.view.enrolled") ||
    user.permissions.includes("presentations.submit.own") ||
    user.permissions.includes("presentations.results.own");

  if (
    !canManageAll &&
    !canManageAssigned &&
    !canViewAssigned &&
    !canGradeAssigned &&
    !canViewStudent
  ) {
    return (
      <main className="mx-auto max-w-xl px-5 py-20">
        <h1 className="text-xl font-semibold">Presentations unavailable</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Your account does not have presentation assessment access. Ask an
          administrator if you need this feature.
        </p>
        <Link href="/" className="mt-5 inline-flex text-sm font-semibold text-[#006b3f]">
          Return to dashboard
        </Link>
      </main>
    );
  }

  const offerings = await prisma.courseOffering.findMany({
    where: {
      course: { isActive: true },
      academicClass: { isActive: true },
      ...(canManageAll
        ? {}
        : { staff: { some: { userId: user.id } } }),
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
    orderBy: [
      { academicYear: { startsAt: "desc" } },
      { course: { code: "asc" } },
    ],
    take: 200,
  });
  const canManage = canManageAll || canManageAssigned;
  const canViewStaffAssessments =
    canManageAll || canManageAssigned || canViewAssigned || canGradeAssigned;

  const assessments = canViewStaffAssessments
    ? await prisma.presentationAssessment.findMany({
        where: {
          courseOfferingId: { in: offerings.map(({ id }) => id) },
        },
        select: {
          id: true,
          courseOfferingId: true,
          title: true,
          instructions: true,
          mode: true,
          status: true,
          createdAt: true,
          resultsPublishedAt: true,
          courseOffering: {
            select: {
              course: { select: { code: true, title: true } },
              academicClass: { select: { code: true } },
              academicYear: { select: { code: true } },
              semester: { select: { name: true } },
            },
          },
          _count: { select: { entries: true, rubricCriteria: true } },
        },
        orderBy: { updatedAt: "desc" },
        take: 100,
      })
    : [];

  const studentAssessments = canViewStudent
    ? await getStudentAssessments(
        user.id,
        user.permissions.includes("presentations.results.own"),
      )
    : [];
  const hasStaffWorkspace = canViewStaffAssessments;

  return (
    <main className="workspace-page mx-auto min-h-screen max-w-6xl px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
      <WorkspaceHeader subtitle="Presentation assessments" />
      <header className="mt-7 flex flex-wrap items-end justify-between gap-5 border-b border-[color:var(--line)] pb-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#006b3f]">
            Course assessments
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-[2rem]">
            Presentations
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
            Set up individual or group presentation assessments for a course
            offering, then schedule entries and assign eligible students.
            Drafts remain private while you configure them.
          </p>
        </div>
        <Link
          href="/"
          className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Dashboard
        </Link>
      </header>

      {canManage ? (
        <section className="mt-7 overflow-hidden rounded-2xl border border-[color:var(--line)] bg-white shadow-sm">
          <div className="border-b border-[color:var(--line)] bg-[#fbfdfb] px-5 py-5 sm:px-7">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-xl bg-[#e6f3ea] text-[#006b3f]"><Presentation size={20} aria-hidden="true" /></span>
              <h2 className="text-lg font-bold">Create an assessment draft</h2>
            </div>
            <p className="mt-1 text-sm leading-5 text-slate-600">
              Choose the course, presentation format, title, and instructions.
              Schedule presentation entries and assign eligible students from
              the course offering roster.
            </p>
          </div>
          </div>
          <div className="space-y-5 px-5 py-6 sm:px-7">
          {offerings.length ? (
            <PresentationAssessmentForm offerings={offerings} />
          ) : (
            <p className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-600">
              No active course offerings are available within your assigned
              course scope.
            </p>
          )}
          </div>
        </section>
      ) : null}

      {hasStaffWorkspace ? (
        <section className="mt-8" aria-labelledby="staff-assessments-heading">
          <div className="mb-4 flex items-end justify-between gap-3">
            <div>
              <h2 id="staff-assessments-heading" className="text-lg font-semibold">
                {canManage ? "Your assessments" : "Assigned course assessments"}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Drafts are visible only to authorised course staff.
              </p>
            </div>
            <span className="text-xs text-slate-500">
              {assessments.length} assessment{assessments.length === 1 ? "" : "s"}
            </span>
          </div>
          {assessments.length ? (
            <div className="grid gap-5 xl:grid-cols-2">
              {assessments.map((assessment) => (
                <article
                  key={assessment.id}
                  className="group rounded-2xl border border-[color:var(--line)] bg-white p-5 shadow-sm transition hover:border-[#b9d5c2] hover:shadow-md sm:p-6"
                >
                  <div className="flex items-start gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[#eff8f2] text-[#006b3f]">
                      <Presentation size={20} aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[#006b3f]">
                        {assessment.courseOffering.course.code} ·{" "}
                        {assessment.courseOffering.academicClass.code} ·{" "}
                        {assessment.courseOffering.academicYear.code}
                      </p>
                      <h3 className="mt-1 font-semibold text-slate-900">
                        {assessment.title}
                      </h3>
                    </div>
                    <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
                      {assessment.status.toLowerCase()}
                    </span>
                  </div>
                  <p className="mt-3 text-sm text-slate-600">
                    {assessment.mode === "GROUP" ? "Group" : "Individual"} ·{" "}
                    {assessment.courseOffering.semester.name}
                  </p>
                  {assessment.instructions ? (
                    <p className="mt-2 line-clamp-3 text-sm leading-5 text-slate-600">
                      {assessment.instructions}
                    </p>
                  ) : null}
                  <div className="mt-4 flex flex-wrap gap-3 border-t border-slate-100 pt-3 text-xs text-slate-500">
                    <span>{assessment._count.entries} entries</span>
                    <span>{assessment._count.rubricCriteria} rubric criteria</span>
                  </div>
                  <Link
                    href={`/presentations/${assessment.id}`}
                    className="mt-4 inline-flex rounded-lg bg-[#006b3f] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[#005531]"
                  >
                    {canManage && assessment.status === "DRAFT"
                      ? "Manage entries"
                      : "View entries"}
                  </Link>
                  {canManage && assessment.status === "DRAFT" ? (
                    <details className="mt-4 border-t border-slate-100 pt-3">
                      <summary className="cursor-pointer text-sm font-semibold text-[#006b3f]">
                        Edit draft details
                      </summary>
                      <div className="mt-4">
                        <PresentationAssessmentForm
                          offerings={offerings}
                          assessment={{
                            ...assessment,
                            modeLocked: assessment._count.entries > 0,
                          }}
                        />
                      </div>
                    </details>
                  ) : null}
                </article>
              ))}
            </div>
          ) : (
            <EmptyState>
              No presentation assessments have been created for these course
              offerings yet.
            </EmptyState>
          )}
        </section>
      ) : null}

      {canViewStudent ? (
        <section className="mt-8" aria-labelledby="student-assessments-heading">
          <div className="mb-4">
            <h2 id="student-assessments-heading" className="text-lg font-semibold">
              Your presentations
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Published assessments for entries assigned to you.
            </p>
          </div>
          {studentAssessments.length ? (
            <div className="grid gap-4 md:grid-cols-2">
              {studentAssessments.map(({ assessment, entries }) => (
                <article
                  key={assessment.id}
                  className="rounded-xl border border-slate-200 bg-white p-5"
                >
                  <p className="text-xs font-semibold text-[#006b3f]">
                    {assessment.courseOffering.course.code} ·{" "}
                    {assessment.courseOffering.academicClass.code} ·{" "}
                    {assessment.courseOffering.academicYear.code}
                  </p>
                  <h3 className="mt-1 font-semibold">{assessment.title}</h3>
                  <p className="mt-1 text-sm text-slate-600">
                    {assessment.courseOffering.semester.name}
                  </p>
                  {assessment.instructions ? (
                    <p className="mt-3 text-sm leading-5 text-slate-600">
                      {assessment.instructions}
                    </p>
                  ) : null}
                  <ul className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                    {entries.map((entry) => (
                      <li key={entry.id} className="rounded-lg bg-slate-50 p-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold text-slate-800">
                              {entry.title}
                            </p>
                            {entry.topic ? (
                              <p className="mt-1 text-sm text-slate-600">
                                {entry.topic}
                              </p>
                            ) : null}
                          </div>
                          <span className="rounded-full bg-white px-2.5 py-1 text-xs capitalize text-slate-600">
                            {entry.status.toLowerCase()}
                          </span>
                        </div>
                        {entry.scheduledAt ? (
                          <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-600">
                            <CalendarDays size={14} aria-hidden="true" />
                            {formatDate(entry.scheduledAt)}
                            {entry.durationMinutes
                              ? ` · ${entry.durationMinutes} minutes`
                              : ""}
                            {entry.location ? ` · ${entry.location}` : ""}
                          </p>
                        ) : null}
                        {entry.submissionDueAt ? (
                          <p className="mt-2 text-xs font-medium text-amber-800">
                            Supporting materials due {formatDate(entry.submissionDueAt)}
                          </p>
                        ) : null}
                        {entry.participants.length > 1 ? (
                          <div className="mt-3">
                            <p className="text-xs font-semibold text-slate-600">
                              Group members
                            </p>
                            <ul className="mt-1 flex flex-wrap gap-1.5">
                              {entry.participants.map((participant) => (
                                <li
                                  key={participant.student.studentNumber}
                                  className="rounded-full bg-white px-2.5 py-1 text-xs text-slate-600"
                                >
                                  {participant.student.user.firstName}{" "}
                                  {participant.student.user.lastName} ·{" "}
                                  {participant.student.studentNumber}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                        <PresentationSubmissionForm
                          entryId={entry.id}
                          status={entry.status}
                          assessmentStatus={assessment.status}
                          submissionText={entry.submissionText}
                          fileName={entry.fileName}
                          submittedAt={entry.submittedAt}
                          submissionDueAt={entry.submissionDueAt}
                        />
                        {entry.grade ? (
                          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                            <p className="font-semibold text-emerald-900">
                              Published result: {entry.grade.score.toFixed(2)} / 100
                            </p>
                            <ul className="mt-2 space-y-2 border-t border-emerald-200 pt-2">
                              {entry.grade.criterionScores.map((criterionScore) => (
                                <li
                                  key={criterionScore.criterionId}
                                  className="flex flex-wrap justify-between gap-2 text-sm text-slate-700"
                                >
                                  <span>{criterionScore.criterion.title}</span>
                                  <span>
                                    {criterionScore.score.toFixed(2)} /{" "}
                                    {criterionScore.criterion.weight.toFixed(2)}
                                  </span>
                                  {criterionScore.comments ? (
                                    <p className="w-full whitespace-pre-wrap text-xs text-slate-600">
                                      {criterionScore.comments}
                                    </p>
                                  ) : null}
                                </li>
                              ))}
                            </ul>
                            {entry.grade.comments ? (
                              <p className="mt-3 whitespace-pre-wrap border-t border-emerald-200 pt-3 text-sm text-slate-700">
                                {entry.grade.comments}
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          ) : (
            <EmptyState>
              You do not have any published presentation entries assigned to
              you yet.
            </EmptyState>
          )}
        </section>
      ) : null}
    </main>
  );
}

async function getStudentAssessments(
  userId: string,
  canViewResults: boolean,
) {
  const student = await prisma.student.findFirst({
    where: {
      userId,
      user: {
        status: "ACTIVE",
        userRoles: { some: { role: { name: "STUDENT" } } },
      },
    },
    select: { id: true },
  });
  if (!student) return [];

  const assessments = await prisma.presentationAssessment.findMany({
    where: {
      status: { in: ["PUBLISHED", "CLOSED"] },
      entries: { some: { participants: { some: { studentId: student.id } } } },
    },
    select: {
      id: true,
      title: true,
      instructions: true,
      status: true,
      resultsPublishedAt: true,
      courseOffering: {
        select: {
          course: { select: { code: true } },
          academicClass: { select: { code: true } },
          academicYear: { select: { code: true } },
          semester: { select: { name: true } },
        },
      },
      entries: {
        where: { participants: { some: { studentId: student.id } } },
        select: {
          id: true,
          title: true,
          topic: true,
          scheduledAt: true,
          submissionDueAt: true,
          durationMinutes: true,
          location: true,
          status: true,
          submissionText: true,
          fileName: true,
          submittedAt: true,
          participants: {
            select: {
              student: {
                select: {
                  studentNumber: true,
                  user: { select: { firstName: true, lastName: true } },
                },
              },
            },
            orderBy: { student: { studentNumber: "asc" } },
          },
        },
        orderBy: { scheduledAt: "asc" },
      },
    },
    orderBy: { updatedAt: "desc" },
  });
  const publishedEntryIds = canViewResults
    ? assessments
        .filter(({ resultsPublishedAt }) => resultsPublishedAt !== null)
        .flatMap(({ entries }) => entries.map(({ id }) => id))
    : [];
  const grades = publishedEntryIds.length
    ? await prisma.presentationGrade.findMany({
        where: {
          entryId: { in: publishedEntryIds },
          entry: {
            participants: { some: { studentId: student.id } },
          },
        },
        select: {
          entryId: true,
          score: true,
          comments: true,
          criterionScores: {
            select: {
              criterionId: true,
              score: true,
              comments: true,
              criterion: { select: { title: true, weight: true } },
            },
            orderBy: { criterion: { position: "asc" } },
          },
        },
      })
    : [];
  const gradesByEntryId = new Map(
    grades.map(({ entryId, ...grade }) => [entryId, grade]),
  );
  return assessments.map(({ entries, ...assessment }) => ({
    assessment,
    entries: entries.map((entry) => ({
      ...entry,
      grade:
        canViewResults && assessment.resultsPublishedAt
          ? gradesByEntryId.get(entry.id) ?? null
          : null,
    })),
  }));
}

function EmptyState({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white px-5 py-8 text-center text-sm text-slate-600">
      {children}
    </div>
  );
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("en-GH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Accra",
  }).format(value);
}

function PresentationsLoading() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f8faf7] px-5">
      <p className="text-sm text-slate-500">Loading presentation assessments...</p>
    </main>
  );
}
