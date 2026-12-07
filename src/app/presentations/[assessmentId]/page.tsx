import { CalendarDays, ChevronLeft, Users } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import {
  PresentationEntryForm,
  PresentationScheduleForm,
  PresentationGradeForm,
  PresentationRubricForm,
  PublishPresentationAssessmentButton,
  PublishPresentationResultsButton,
  type PresentationGradeCriterionOption,
  type PresentationGradeDraft,
} from "@/app/presentations/forms";
import { WorkspaceHeader } from "@/app/workspace-header";
import { getCurrentUser } from "@/lib/current-user";
import { canManagePresentationOffering } from "@/lib/presentation-access";
import { prisma } from "@/lib/prisma";

export default function PresentationAssessmentDetailPage({
  params,
}: {
  params: Promise<{ assessmentId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#f8faf7] px-5">
          <p className="text-sm text-slate-500">Loading presentation assessment...</p>
        </main>
      }
    >
      <PresentationAssessmentContent params={params} />
    </Suspense>
  );
}

async function PresentationAssessmentContent({
  params,
}: {
  params: Promise<{ assessmentId: string }>;
}) {
  const { assessmentId } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const canManageAll = user.permissions.includes("presentations.manage");
  const canManageAssigned = user.permissions.includes(
    "presentations.manage.assigned",
  );
  const canViewAssigned =
    user.permissions.includes("presentations.view.assigned") ||
    user.permissions.includes("presentations.grade.assigned");
  if (!canManageAll && !canManageAssigned && !canViewAssigned) notFound();

  const assessment = await prisma.presentationAssessment.findFirst({
    where: {
      id: assessmentId,
      ...(canManageAll
        ? {}
        : { courseOffering: { staff: { some: { userId: user.id } } } }),
    },
    select: {
      id: true,
      title: true,
      instructions: true,
      mode: true,
      status: true,
      resultsPublishedAt: true,
      courseOffering: {
        select: {
          id: true,
          classId: true,
          academicYearId: true,
          course: { select: { code: true, title: true } },
          academicClass: { select: { code: true, name: true } },
          academicYear: { select: { code: true, name: true } },
          semester: { select: { name: true } },
          staff: {
            where: { userId: user.id },
            select: { id: true },
          },
        },
      },
      entries: {
        select: {
          id: true,
          title: true,
          topic: true,
          scheduledAt: true,
          submissionDueAt: true,
          durationMinutes: true,
          location: true,
          status: true,
          updatedAt: true,
          submissionText: true,
          fileName: true,
          submittedAt: true,
          grade: {
            select: {
              id: true,
              score: true,
              comments: true,
              criterionScores: {
                select: { criterionId: true, score: true, comments: true },
              },
            },
          },
          participants: {
            select: {
              studentId: true,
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
        orderBy: [{ scheduledAt: "asc" }, { createdAt: "asc" }],
      },
      rubricCriteria: {
        select: {
          id: true,
          title: true,
          description: true,
          weight: true,
          position: true,
        },
        orderBy: { position: "asc" },
      },
    },
  });
  if (!assessment) notFound();

  const canManage = canManagePresentationOffering(
    user.permissions,
    assessment.courseOffering.staff.length > 0,
  );
  const canGrade =
    user.permissions.includes("presentations.manage") ||
    (user.permissions.includes("presentations.grade.assigned") &&
      assessment.courseOffering.staff.length > 0);
  const assessmentAllowsGrading = ["PUBLISHED", "CLOSED"].includes(
    assessment.status,
  );
  const canEditDraft = canManage && assessment.status === "DRAFT";
  const hasGrades = assessment.entries.some((entry) => entry.grade !== null);
  const canEditRubric = canEditDraft && !hasGrades;
  const students = canEditDraft
    ? await prisma.classEnrollment.findMany({
        where: {
          classId: assessment.courseOffering.classId,
          academicYearId: assessment.courseOffering.academicYearId,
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
        orderBy: { student: { studentNumber: "asc" } },
      }).then((enrollments) =>
        enrollments.map(({ student }) => ({
          id: student.id,
          studentNumber: student.studentNumber,
          firstName: student.user.firstName,
          lastName: student.user.lastName,
        })),
      )
    : [];

  return (
    <main className="workspace-page mx-auto min-h-screen max-w-6xl px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
      <WorkspaceHeader subtitle="Presentation assessment" />
      <Link
        href="/presentations"
        className="mt-6 inline-flex items-center gap-1 text-sm font-semibold text-[#006b3f] hover:underline"
      >
        <ChevronLeft size={16} aria-hidden="true" />
        All presentation assessments
      </Link>

      <header className="mt-5 overflow-hidden rounded-2xl border border-[color:var(--line)] bg-white shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-5 p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#006b3f]">
              {assessment.courseOffering.course.code} ·{" "}
              {assessment.courseOffering.academicClass.code} ·{" "}
              {assessment.courseOffering.academicYear.code}
            </p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight">
              {assessment.title}
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              {assessment.courseOffering.course.title} ·{" "}
              {assessment.courseOffering.academicClass.name} ·{" "}
              {assessment.courseOffering.semester.name}
            </p>
          </div>
          <div className="flex flex-col items-start sm:items-end">
            <span className="rounded-full bg-amber-50 px-3 py-1.5 text-xs font-semibold capitalize text-amber-900">
              {assessment.status.toLowerCase()}
            </span>
            {canEditDraft ? (
              <PublishPresentationAssessmentButton assessmentId={assessment.id} />
            ) : null}
            {canGrade && assessmentAllowsGrading ? (
              assessment.resultsPublishedAt ? (
                <p className="mt-3 text-xs font-medium text-emerald-800">
                  Results published {formatDate(assessment.resultsPublishedAt)}
                </p>
              ) : (
                <PublishPresentationResultsButton assessmentId={assessment.id} />
              )
            ) : null}
          </div>
        </div>
        {assessment.instructions ? (
          <p className="mt-5 whitespace-pre-wrap border-t border-slate-100 pt-4 text-sm leading-6 text-slate-700">
            {assessment.instructions}
          </p>
        ) : null}
        <div className="mt-5 flex flex-wrap items-center gap-3 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5">
            <Users size={14} aria-hidden="true" />
            {assessment.mode === "GROUP" ? "Group assessment" : "Individual assessment"}
          </span>
          <span>
            {assessment.entries.length} entr
            {assessment.entries.length === 1 ? "y" : "ies"}
          </span>
        </div>
        </div>
      </header>

      <section className="mt-9" aria-labelledby="presentation-rubric-heading">
        <div className="mb-4">
          <h2 id="presentation-rubric-heading" className="text-xl font-bold tracking-tight">
            Marking rubric
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Criterion weights must be positive and total exactly 100%.
          </p>
        </div>
        {canEditRubric ? (
          <details className="rounded-xl border border-[#b9dfc5] bg-white p-5">
            <summary className="cursor-pointer font-semibold text-[#005531]">
              {assessment.rubricCriteria.length
                ? "Edit weighted rubric"
                : "Create weighted rubric"}
            </summary>
            <div className="mt-4 border-t border-slate-100 pt-4">
              <PresentationRubricForm
                assessmentId={assessment.id}
                criteria={assessment.rubricCriteria}
              />
            </div>
          </details>
        ) : assessment.rubricCriteria.length ? (
          <ol className="space-y-0 rounded-2xl border border-[color:var(--line)] bg-white px-5 py-2 shadow-sm sm:px-6">
            {assessment.rubricCriteria.map((criterion, index) => (
              <li
                key={criterion.id}
                className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3 last:border-0 last:pb-0"
              >
                <div>
                  <p className="font-medium text-slate-800">
                    {index + 1}. {criterion.title}
                  </p>
                  {criterion.description ? (
                    <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">
                      {criterion.description}
                    </p>
                  ) : null}
                </div>
                <span className="shrink-0 rounded-full bg-[#eff8f2] px-3 py-1 text-sm font-semibold text-[#005531]">
                  {criterion.weight.toFixed(2)}%
                </span>
              </li>
            ))}
            <li className="flex justify-between border-t border-slate-200 pt-3 text-sm font-semibold text-slate-800">
              <span>Total</span>
              <span>
                {assessment.rubricCriteria
                  .reduce((total, criterion) => total + criterion.weight, 0)
                  .toFixed(2)}
                %
              </span>
            </li>
          </ol>
        ) : (
          <p className="rounded-xl border border-dashed border-slate-300 bg-white px-5 py-5 text-sm text-slate-600">
            No rubric criteria have been added.
          </p>
        )}
        {canEditDraft && hasGrades ? (
          <p className="mt-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
            The rubric is locked because grading has started.
          </p>
        ) : null}
      </section>

      <section className="mt-9" aria-labelledby="presentation-entries-heading">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="presentation-entries-heading" className="text-xl font-bold tracking-tight">
              Presentation entries
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Add a scheduled entry and assign eligible students from this course.
            </p>
          </div>
          {canEditDraft ? (
            <span className="text-xs text-slate-500">
              {assessment.mode === "GROUP"
                ? "Each group needs at least two students."
                : "Each individual entry needs exactly one student."}
            </span>
          ) : null}
        </div>

        {canEditDraft ? (
          <details className="mb-4 rounded-xl border border-[#b9dfc5] bg-white p-5">
            <summary className="cursor-pointer font-semibold text-[#005531]">
              Add presentation entry
            </summary>
            <div className="mt-4 border-t border-slate-100 pt-4">
              {students.length ? (
                <PresentationEntryForm
                  assessmentId={assessment.id}
                  mode={assessment.mode}
                  students={students}
                />
              ) : (
                <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  There are no active student enrolments for this course offering.
                </p>
              )}
            </div>
          </details>
        ) : null}

        {assessment.entries.length ? (
          <div className="space-y-4">
            {assessment.entries.map((entry) => (
              <article
                key={entry.id}
                className="rounded-2xl border border-[color:var(--line)] bg-white p-5 shadow-sm sm:p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold text-slate-900">{entry.title}</h3>
                    {entry.topic ? (
                      <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">
                        {entry.topic}
                      </p>
                    ) : null}
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs capitalize text-slate-700">
                    {entry.status.toLowerCase()}
                  </span>
                </div>
                {entry.scheduledAt ? (
                  <p className="mt-3 flex flex-wrap items-center gap-1.5 text-sm text-slate-600">
                    <CalendarDays size={15} aria-hidden="true" />
                    {formatDate(entry.scheduledAt)}
                    {entry.durationMinutes ? ` · ${entry.durationMinutes} minutes` : ""}
                    {entry.location ? ` · ${entry.location}` : ""}
                  </p>
                ) : (
                  <p className="mt-3 text-sm text-slate-500">Not scheduled yet.</p>
                )}
                {entry.submissionDueAt ? (
                  <p className="mt-2 text-sm text-slate-600">
                    Supporting materials due {formatDate(entry.submissionDueAt)}
                  </p>
                ) : null}
                {canManage &&
                assessment.status === "PUBLISHED" &&
                assessment.resultsPublishedAt === null &&
                entry.submittedAt === null &&
                entry.grade === null ? (
                  <details className="mt-4 border-t border-slate-100 pt-3">
                    <summary className="cursor-pointer text-sm font-semibold text-[#006b3f]">
                      Change schedule or deadline
                    </summary>
                    <div className="mt-4">
                      <PresentationScheduleForm
                        assessmentId={assessment.id}
                        entry={entry}
                      />
                    </div>
                  </details>
                ) : null}
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Participants ({entry.participants.length})
                  </p>
                  {entry.participants.length ? (
                    <ul className="mt-2 flex flex-wrap gap-2">
                      {entry.participants.map(({ studentId, student }) => (
                        <li
                          key={studentId}
                          className="rounded-full bg-[#eff8f2] px-3 py-1.5 text-xs text-[#004b2b]"
                        >
                          {student.user.firstName} {student.user.lastName} ·{" "}
                          {student.studentNumber}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-sm text-slate-500">
                      No participants assigned.
                    </p>
                  )}
                </div>
                {entry.submittedAt || entry.submissionText || entry.fileName ? (
                  <div className="mt-4 border-t border-slate-100 pt-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Supporting submission
                    </p>
                    {entry.submittedAt ? (
                      <p className="mt-1 text-xs text-slate-500">
                        Submitted {formatDate(entry.submittedAt)}
                      </p>
                    ) : null}
                    {entry.submissionText ? (
                      <p className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm leading-6 text-slate-700">
                        {entry.submissionText}
                      </p>
                    ) : null}
                    {entry.fileName ? (
                      <a
                        href={`/api/private-documents/presentation-submission/${entry.id}`}
                        className="mt-2 inline-flex text-sm font-medium text-[#006b3f] underline"
                      >
                        Download {entry.fileName}
                      </a>
                    ) : null}
                  </div>
                ) : null}
                    {canGrade && assessmentAllowsGrading ? (
                      <div className="mt-4 border-t border-slate-100 pt-3">
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Grading and feedback
                        </p>
                        <PresentationGradeForm
                          assessmentId={assessment.id}
                          entryId={entry.id}
                          criteria={assessment.rubricCriteria.map(
                            (criterion): PresentationGradeCriterionOption => {
                              const existingScore = entry.grade?.criterionScores.find(
                                ({ criterionId }) => criterionId === criterion.id,
                              );
                              return {
                                ...criterion,
                                score: existingScore?.score ?? null,
                                scoreComments: existingScore?.comments ?? null,
                              };
                            },
                          )}
                          grade={
                            entry.grade
                              ? ({
                                  score: entry.grade.score,
                                  comments: entry.grade.comments,
                                  criterionScores: entry.grade.criterionScores,
                                } satisfies PresentationGradeDraft)
                              : null
                          }
                          readOnly={assessment.resultsPublishedAt !== null}
                        />
                      </div>
                    ) : null}
                {canEditDraft && !entry.grade ? (
                  <details className="mt-4 border-t border-slate-100 pt-3">
                    <summary className="cursor-pointer text-sm font-semibold text-[#006b3f]">
                      Edit entry and participants
                    </summary>
                    <div className="mt-4">
                      <PresentationEntryForm
                        assessmentId={assessment.id}
                        mode={assessment.mode}
                        students={students}
                        entry={entry}
                      />
                    </div>
                  </details>
                ) : null}
              </article>
            ))}
          </div>
        ) : !canEditDraft ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white px-5 py-8 text-center text-sm text-slate-600">
            No presentation entries have been added.
          </div>
        ) : null}
      </section>
    </main>
  );
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("en-GH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Accra",
  }).format(value);
}
