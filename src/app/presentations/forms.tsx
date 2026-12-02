"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import {
  savePresentationEntry,
  savePresentationAssessment,
  savePresentationRubric,
  savePresentationSubmission,
  publishPresentationAssessment,
  publishPresentationResults,
  savePresentationGrade,
  reschedulePresentationEntry,
  type PresentationActionState,
} from "@/app/presentations/actions";

type OfferingOption = {
  id: string;
  course: { code: string; title: string };
  academicClass: { code: string };
  academicYear: { code: string };
  semester: { name: string };
};

type AssessmentDraft = {
  id: string;
  courseOfferingId: string;
  title: string;
  instructions: string | null;
  mode: "INDIVIDUAL" | "GROUP";
  modeLocked?: boolean;
};

export type PresentationStudentOption = {
  id: string;
  studentNumber: string;
  firstName: string;
  lastName: string;
};

type PresentationEntryDraft = {
  id: string;
  title: string;
  topic: string | null;
  scheduledAt: Date | null;
  submissionDueAt: Date | null;
  durationMinutes: number | null;
  location: string | null;
  participants: { studentId: string }[];
};

export type PresentationRubricCriterionOption = {
  id: string;
  title: string;
  description: string | null;
  weight: number;
};

export type PresentationGradeCriterionOption = PresentationRubricCriterionOption & {
  score: number | null;
  scoreComments: string | null;
};

export type PresentationGradeDraft = {
  score: number;
  comments: string | null;
  criterionScores: {
    criterionId: string;
    score: number;
    comments: string | null;
  }[];
};

type RubricCriterionDraft = {
  title: string;
  description: string;
  weight: string;
};

const fieldClassName =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-[#006b3f] focus:ring-2 focus:ring-[#006b3f]/15";

export function PresentationAssessmentForm({
  offerings,
  assessment,
}: {
  offerings: OfferingOption[];
  assessment?: AssessmentDraft;
}) {
  const [state, formAction, isPending] = useActionState(
    savePresentationAssessment,
    {},
  );

  return (
    <form action={formAction} className="space-y-4">
      {assessment ? (
        <input type="hidden" name="assessmentId" value={assessment.id} />
      ) : null}
      <label className="block text-sm font-medium text-slate-700">
        Course offering
        <select
          name="courseOfferingId"
          required
          defaultValue={assessment?.courseOfferingId ?? ""}
          className={fieldClassName}
        >
          <option value="" disabled>
            Select an active course offering
          </option>
          {offerings.map((offering) => (
            <option key={offering.id} value={offering.id}>
              {offering.course.code} — {offering.course.title} ·{" "}
              {offering.academicClass.code} · {offering.academicYear.code},{" "}
              {offering.semester.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm font-medium text-slate-700">
        Assessment title
        <input
          name="title"
          required
          minLength={2}
          maxLength={160}
          defaultValue={assessment?.title ?? ""}
          placeholder="e.g. Teaching methods group presentations"
          className={fieldClassName}
        />
      </label>
      <label className="block text-sm font-medium text-slate-700">
        Instructions <span className="font-normal text-slate-500">(optional)</span>
        <textarea
          name="instructions"
          maxLength={10000}
          rows={4}
          defaultValue={assessment?.instructions ?? ""}
          placeholder="Explain the presentation expectations and requirements."
          className={fieldClassName}
        />
      </label>
      {assessment?.modeLocked ? (
        <div>
          <input type="hidden" name="mode" value={assessment.mode} />
          <p className="text-sm font-medium text-slate-700">Presentation format</p>
          <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2.5 text-sm text-slate-700">
            {assessment.mode === "GROUP" ? "Group" : "Individual"} — format is
            fixed once entries are created.
          </p>
        </div>
      ) : (
        <fieldset>
          <legend className="text-sm font-medium text-slate-700">
            Presentation format
          </legend>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 hover:border-[#8fc9a3]">
              <input
                type="radio"
                name="mode"
                value="INDIVIDUAL"
                defaultChecked={assessment?.mode !== "GROUP"}
                className="mt-1 accent-[#006b3f]"
              />
              <span>
                <span className="block text-sm font-semibold text-slate-800">
                  Individual
                </span>
                <span className="mt-0.5 block text-xs leading-5 text-slate-500">
                  Each presentation entry is for one student.
                </span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 hover:border-[#8fc9a3]">
              <input
                type="radio"
                name="mode"
                value="GROUP"
                defaultChecked={assessment?.mode === "GROUP"}
                className="mt-1 accent-[#006b3f]"
              />
              <span>
                <span className="block text-sm font-semibold text-slate-800">
                  Group
                </span>
                <span className="mt-0.5 block text-xs leading-5 text-slate-500">
                  Students will be assigned to presentation groups.
                </span>
              </span>
            </label>
          </div>
        </fieldset>
      )}
      <p className="rounded-lg bg-[#eff8f2] px-3 py-2.5 text-xs leading-5 text-[#004b2b]">
        This saves a draft only. Students cannot see it until it is configured
        and published.
      </p>
      <ActionMessage state={state} />
      <button
        type="submit"
        disabled={isPending || offerings.length === 0}
        className="rounded-lg bg-[#006b3f] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#005531] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isPending
          ? "Saving..."
          : assessment
            ? "Save draft changes"
            : "Create draft"}
      </button>
    </form>
  );
}

export function PublishPresentationAssessmentButton({
  assessmentId,
}: {
  assessmentId: string;
}) {
  const [state, formAction, isPending] = useActionState(
    publishPresentationAssessment,
    {},
  );

  return (
    <div className="mt-3">
      <form action={formAction}>
        <input type="hidden" name="assessmentId" value={assessmentId} />
        <button
          type="submit"
          disabled={isPending}
          className="rounded-lg bg-[#006b3f] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[#005531] disabled:cursor-wait disabled:opacity-60"
        >
          {isPending ? "Publishing..." : "Publish to assigned students"}
        </button>
      </form>
      <div className="mt-2">
        <ActionMessage state={state} />
      </div>
    </div>
  );
}

export function PublishPresentationResultsButton({
  assessmentId,
}: {
  assessmentId: string;
}) {
  const [state, formAction, isPending] = useActionState(
    publishPresentationResults,
    {},
  );

  return (
    <div className="mt-3">
      <form action={formAction}>
        <input type="hidden" name="assessmentId" value={assessmentId} />
        <button
          type="submit"
          disabled={isPending}
          className="rounded-lg bg-[#006b3f] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[#005531] disabled:cursor-wait disabled:opacity-60"
        >
          {isPending ? "Publishing..." : "Publish results"}
        </button>
      </form>
      <p className="mt-1 text-xs text-slate-500">
        All entries must be graded. Assigned students will be notified.
      </p>
      <div className="mt-2">
        <ActionMessage state={state} />
      </div>
    </div>
  );
}

export function PresentationEntryForm({
  assessmentId,
  mode,
  students,
  entry,
}: {
  assessmentId: string;
  mode: "INDIVIDUAL" | "GROUP";
  students: PresentationStudentOption[];
  entry?: PresentationEntryDraft;
}) {
  const [state, formAction, isPending] = useActionState(savePresentationEntry, {});
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>(
    entry?.participants.map(({ studentId }) => studentId) ?? [],
  );
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const visibleStudents = useMemo(
    () =>
      students.filter((student) =>
        `${student.firstName} ${student.lastName} ${student.studentNumber}`
          .toLocaleLowerCase()
          .includes(normalizedSearch),
      ),
    [normalizedSearch, students],
  );

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="assessmentId" value={assessmentId} />
      {entry ? <input type="hidden" name="entryId" value={entry.id} /> : null}
      <input
        type="hidden"
        name="participantIds"
        value={JSON.stringify(selectedIds)}
      />
      <label className="block text-sm font-medium text-slate-700">
        Entry title
        <input
          name="title"
          required
          minLength={2}
          maxLength={160}
          defaultValue={entry?.title ?? ""}
          placeholder={mode === "GROUP" ? "e.g. Group 1" : "e.g. Individual presentation"}
          className={fieldClassName}
        />
      </label>
      <label className="block text-sm font-medium text-slate-700">
        Topic <span className="font-normal text-slate-500">(optional)</span>
        <textarea
          name="topic"
          maxLength={1000}
          rows={2}
          defaultValue={entry?.topic ?? ""}
          className={fieldClassName}
        />
      </label>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
          Presentation date and time
          <input
            type="datetime-local"
            name="scheduledAt"
            defaultValue={entry?.scheduledAt?.toISOString().slice(0, 16) ?? ""}
            className={fieldClassName}
          />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Duration (minutes)
          <input
            type="number"
            name="durationMinutes"
            min={1}
            max={240}
            step={1}
            defaultValue={entry?.durationMinutes ?? ""}
            className={fieldClassName}
          />
        </label>
      </div>
      <label className="block text-sm font-medium text-slate-700">
        Submission deadline <span className="font-normal text-slate-500">(optional; Ghana time)</span>
        <input
          type="datetime-local"
          name="submissionDueAt"
          defaultValue={entry?.submissionDueAt?.toISOString().slice(0, 16) ?? ""}
          className={fieldClassName}
        />
      </label>
      <label className="block text-sm font-medium text-slate-700">
        Venue <span className="font-normal text-slate-500">(optional)</span>
        <input
          name="location"
          maxLength={200}
          defaultValue={entry?.location ?? ""}
          placeholder="e.g. EIST Seminar Room"
          className={fieldClassName}
        />
      </label>

      <fieldset>
        <legend className="text-sm font-semibold text-slate-800">
          Assign {mode === "GROUP" ? "group members" : "student"}
          <span className="ml-1 font-normal text-slate-500">
            ({selectedIds.length} selected)
          </span>
        </legend>
        <p className="mt-1 text-xs leading-5 text-slate-500">
          Only active students enrolled in this course offering are listed.
          {mode === "GROUP" ? " Group entries need at least two students." : ""}
        </p>
        {students.length ? (
          <>
            <label className="sr-only" htmlFor={`student-search-${assessmentId}-${entry?.id ?? "new"}`}>
              Search enrolled students
            </label>
            <input
              id={`student-search-${assessmentId}-${entry?.id ?? "new"}`}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
              placeholder="Search by name or student number"
              className={fieldClassName}
            />
            <div className="mt-2 max-h-56 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
              {visibleStudents.length ? (
                visibleStudents.map((student) => (
                  <label
                    key={student.id}
                    className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-sm hover:bg-[#eff8f2]"
                  >
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(student.id)}
                      onChange={(event) => {
                        const checked = event.currentTarget.checked;
                        setSelectedIds((current) =>
                          checked
                            ? [...current, student.id]
                            : current.filter((id) => id !== student.id),
                        );
                      }}
                      className="size-4 accent-[#006b3f]"
                    />
                    <span className="min-w-0">
                      <span className="block font-medium text-slate-800">
                        {student.firstName} {student.lastName}
                      </span>
                      <span className="text-xs text-slate-500">
                        {student.studentNumber}
                      </span>
                    </span>
                  </label>
                ))
              ) : (
                <p className="px-2 py-3 text-sm text-slate-500">
                  No enrolled students match that search.
                </p>
              )}
            </div>
          </>
        ) : (
          <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
            There are no active student enrolments for this course offering.
          </p>
        )}
      </fieldset>
      <ActionMessage state={state} />
      <button
        type="submit"
        disabled={isPending || students.length === 0}
        className="rounded-lg bg-[#006b3f] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#005531] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isPending
          ? "Saving..."
          : entry
            ? "Save entry and participants"
            : "Create entry"}
      </button>
    </form>
  );
}

export function PresentationScheduleForm({
  assessmentId,
  entry,
}: {
  assessmentId: string;
  entry: {
    id: string;
    scheduledAt: Date | null;
    submissionDueAt: Date | null;
    durationMinutes: number | null;
    location: string | null;
  };
}) {
  const [state, formAction, isPending] = useActionState(
    reschedulePresentationEntry,
    {},
  );
  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="assessmentId" value={assessmentId} />
      <input type="hidden" name="entryId" value={entry.id} />
      <label className="block text-sm font-medium text-slate-700">
        Presentation date and time
        <input
          type="datetime-local"
          name="scheduledAt"
          defaultValue={entry.scheduledAt?.toISOString().slice(0, 16) ?? ""}
          className={fieldClassName}
        />
      </label>
      <label className="block text-sm font-medium text-slate-700">
        Supporting-material deadline
        <input
          type="datetime-local"
          name="submissionDueAt"
          defaultValue={entry.submissionDueAt?.toISOString().slice(0, 16) ?? ""}
          className={fieldClassName}
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-medium text-slate-700">
          Duration (minutes)
          <input
            type="number"
            name="durationMinutes"
            min={1}
            max={240}
            step={1}
            defaultValue={entry.durationMinutes ?? ""}
            className={fieldClassName}
          />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Venue
          <input
            name="location"
            maxLength={200}
            defaultValue={entry.location ?? ""}
            className={fieldClassName}
          />
        </label>
      </div>
      <p className="text-xs text-slate-500">
        Changes are sent to assigned students. Leave a date empty to remove it.
      </p>
      <ActionMessage state={state} />
      <button
        type="submit"
        disabled={isPending}
        className="rounded-lg border border-[#006b3f] px-3.5 py-2 text-sm font-semibold text-[#006b3f] hover:bg-[#eff8f2] disabled:opacity-60"
      >
        {isPending ? "Updating schedule..." : "Update schedule"}
      </button>
    </form>
  );
}

export function PresentationRubricForm({
  assessmentId,
  criteria,
}: {
  assessmentId: string;
  criteria: PresentationRubricCriterionOption[];
}) {
  const [state, formAction, isPending] = useActionState(savePresentationRubric, {});
  const [draftCriteria, setDraftCriteria] = useState<RubricCriterionDraft[]>(
    criteria.map(({ title, description, weight }) => ({
      title,
      description: description ?? "",
      weight: weight.toFixed(2),
    })),
  );
  const totalHundredths = useMemo(
    () =>
      draftCriteria.reduce((total, criterion) => {
        const weight = Number(criterion.weight);
        return total + (Number.isFinite(weight) ? Math.round(weight * 100) : 0);
      }, 0),
    [draftCriteria],
  );
  const isTotalValid = totalHundredths === 10000;

  function updateCriterion(
    index: number,
    field: keyof RubricCriterionDraft,
    value: string,
  ) {
    setDraftCriteria((current) =>
      current.map((criterion, currentIndex) =>
        currentIndex === index
          ? { ...criterion, [field]: value }
          : criterion,
      ),
    );
  }

  function moveCriterion(index: number, direction: -1 | 1) {
    setDraftCriteria((current) => {
      const target = index + direction;
      if (target < 0 || target >= current.length) return current;
      const reordered = [...current];
      [reordered[index], reordered[target]] = [
        reordered[target],
        reordered[index],
      ];
      return reordered;
    });
  }

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="assessmentId" value={assessmentId} />
      <input
        type="hidden"
        name="criteria"
        value={JSON.stringify(draftCriteria)}
      />
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-slate-800">
          Weighted rubric criteria
        </legend>
        <p className="text-xs leading-5 text-slate-500">
          Add criterion titles, optional descriptions, and weights. Order
          determines the marking sequence; weights must total exactly 100%.
        </p>
        {draftCriteria.length ? (
          <ol className="space-y-3">
            {draftCriteria.map((criterion, index) => (
              <li
                key={index}
                className="rounded-lg border border-slate-200 bg-slate-50 p-3"
              >
                <div className="flex items-start gap-3">
                  <span className="pt-2 text-sm font-semibold text-slate-500">
                    {index + 1}.
                  </span>
                  <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
                    <label className="block text-xs font-medium text-slate-700">
                      Criterion title
                      <input
                        required
                        minLength={2}
                        maxLength={120}
                        value={criterion.title}
                        onChange={(event) =>
                          updateCriterion(index, "title", event.currentTarget.value)
                        }
                        aria-label={`Criterion ${index + 1} title`}
                        className={fieldClassName}
                      />
                    </label>
                    <label className="block text-xs font-medium text-slate-700">
                      Weight (%)
                      <input
                        required
                        type="number"
                        min={0.01}
                        max={100}
                        step={0.01}
                        value={criterion.weight}
                        onChange={(event) =>
                          updateCriterion(index, "weight", event.currentTarget.value)
                        }
                        aria-label={`Criterion ${index + 1} weight percentage`}
                        className={fieldClassName}
                      />
                    </label>
                    <label className="block text-xs font-medium text-slate-700 sm:col-span-2">
                      Description <span className="font-normal">(optional)</span>
                      <textarea
                        maxLength={1000}
                        rows={2}
                        value={criterion.description}
                        onChange={(event) =>
                          updateCriterion(index, "description", event.currentTarget.value)
                        }
                        aria-label={`Criterion ${index + 1} description`}
                        className={fieldClassName}
                      />
                    </label>
                  </div>
                  <div className="flex shrink-0 flex-col gap-1">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => moveCriterion(index, -1)}
                      aria-label={`Move criterion ${index + 1} up`}
                      className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-white disabled:opacity-40"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      disabled={index === draftCriteria.length - 1}
                      onClick={() => moveCriterion(index, 1)}
                      aria-label={`Move criterion ${index + 1} down`}
                      className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-700 hover:bg-white disabled:opacity-40"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDraftCriteria((current) =>
                          current.filter((_, currentIndex) => currentIndex !== index),
                        )
                      }
                      aria-label={`Remove criterion ${index + 1}`}
                      className="rounded border border-red-200 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-600">
            No criteria added yet.
          </p>
        )}
      </fieldset>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          disabled={draftCriteria.length >= 20}
          onClick={() =>
            setDraftCriteria((current) => [
              ...current,
              { title: "", description: "", weight: "" },
            ])
          }
          className="rounded-lg border border-[#006b3f] px-3.5 py-2 text-sm font-semibold text-[#006b3f] hover:bg-[#eff8f2] disabled:cursor-not-allowed disabled:opacity-50"
        >
          Add criterion
        </button>
        <p
          aria-live="polite"
          className={`text-sm font-semibold ${isTotalValid ? "text-emerald-700" : "text-amber-800"}`}
        >
          Total: {(totalHundredths / 100).toFixed(2)}%{" "}
          {isTotalValid ? "· Ready" : "· Must equal 100%"}
        </p>
      </div>
      <ActionMessage state={state} />
      <button
        type="submit"
        disabled={isPending || !isTotalValid || draftCriteria.length === 0}
        className="rounded-lg bg-[#006b3f] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#005531] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isPending ? "Saving rubric..." : "Save rubric"}
      </button>
    </form>
  );
}

export function PresentationSubmissionForm({
  entryId,
  status,
  assessmentStatus,
  submissionText,
  fileName,
  submittedAt,
  submissionDueAt,
}: {
  entryId: string;
  status: string;
  assessmentStatus: string;
  submissionText: string | null;
  fileName: string | null;
  submittedAt: Date | null;
  submissionDueAt: Date | null;
}) {
  const [state, formAction, isPending] = useActionState(
    savePresentationSubmission,
    {},
  );
  const [currentTime, setCurrentTime] = useState<number | null>(null);
  useEffect(() => {
    const updateTime = () => setCurrentTime(Date.now());
    updateTime();
    const intervalId = window.setInterval(updateTime, 30_000);
    return () => window.clearInterval(intervalId);
  }, []);
  const deadlinePassed =
    submissionDueAt !== null &&
    (currentTime === null || submissionDueAt.getTime() <= currentTime);
  const isLocked =
    assessmentStatus !== "PUBLISHED" ||
    ["SUBMITTED", "PRESENTED", "GRADED"].includes(status) ||
    deadlinePassed;

  return (
    <div className="mt-4 border-t border-slate-200 pt-4">
      <h4 className="text-sm font-semibold text-slate-800">
        Supporting materials
      </h4>
      {fileName ? (
        <p className="mt-2 text-sm text-slate-600">
          Attached document:{" "}
          <a
            href={`/api/private-documents/presentation-submission/${entryId}`}
            className="font-medium text-[#006b3f] underline"
          >
            {fileName}
          </a>
        </p>
      ) : null}
      {isLocked ? (
        <div className="mt-3 space-y-2">
          {submissionDueAt ? (
            <p className="text-xs font-medium text-amber-800">
              Submission deadline:{" "}
              {new Intl.DateTimeFormat("en-GH", {
                dateStyle: "medium",
                timeStyle: "short",
                timeZone: "Africa/Accra",
              }).format(submissionDueAt)}
            </p>
          ) : null}
          {submissionText ? (
            <p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm leading-6 text-slate-700">
              {submissionText}
            </p>
          ) : null}
          {submittedAt ? (
            <p className="text-xs text-slate-500">
              Submitted{" "}
              {new Intl.DateTimeFormat("en-GH", {
                dateStyle: "medium",
                timeStyle: "short",
                timeZone: "Africa/Accra",
              }).format(submittedAt)}
            </p>
          ) : null}
          <p className="text-xs text-slate-500">
            {submittedAt
              ? "This group submission has been submitted and is locked."
              : assessmentStatus !== "PUBLISHED"
                ? "This assessment is closed and is no longer accepting submissions."
                : deadlinePassed
                  ? "The submission deadline has passed."
                : "This presentation entry is no longer accepting supporting materials."}
          </p>
        </div>
      ) : (
        <form action={formAction} className="mt-3 space-y-3">
          {submissionDueAt ? (
            <p className="text-xs font-medium text-amber-800">
              Submission deadline:{" "}
              {new Intl.DateTimeFormat("en-GH", {
                dateStyle: "medium",
                timeStyle: "short",
                timeZone: "Africa/Accra",
              }).format(submissionDueAt)}
            </p>
          ) : null}
          <input type="hidden" name="entryId" value={entryId} />
          <label className="block text-sm font-medium text-slate-700">
            Supporting text <span className="font-normal text-slate-500">(optional)</span>
            <textarea
              name="content"
              maxLength={50000}
              rows={5}
              defaultValue={submissionText ?? ""}
              disabled={isPending}
              className={fieldClassName}
              placeholder="Add notes or supporting information for your presentation..."
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Attach a document <span className="font-normal text-slate-500">(optional)</span>
            <input
              type="file"
              name="file"
              accept=".pdf,.docx,.pptx,.xlsx,.txt"
              disabled={isPending}
              className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-semibold"
            />
            <span className="mt-1 block text-xs font-normal text-slate-500">
              PDF, DOCX, PPTX, XLSX, or TXT; maximum 10 MB. Uploading a new file
              replaces the current attachment.
            </span>
          </label>
          <p className="rounded-lg bg-[#eff8f2] px-3 py-2.5 text-xs leading-5 text-[#004b2b]">
            Group members share one submission. Any assigned member can update
            the draft; final submission locks it for the group.
          </p>
          <ActionMessage state={state} />
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              name="intent"
              value="draft"
              disabled={isPending}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              Save draft
            </button>
            <button
              type="submit"
              name="intent"
              value="submit"
              disabled={isPending}
              className="rounded-lg bg-[#006b3f] px-3 py-2 text-sm font-semibold text-white hover:bg-[#005531] disabled:opacity-60"
            >
              {isPending ? "Submitting..." : "Submit for assessment"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export function PresentationGradeForm({
  assessmentId,
  entryId,
  criteria,
  grade,
  readOnly = false,
}: {
  assessmentId: string;
  entryId: string;
  criteria: PresentationGradeCriterionOption[];
  grade: PresentationGradeDraft | null;
  readOnly?: boolean;
}) {
  const [state, formAction, isPending] = useActionState(savePresentationGrade, {});
  const [scores, setScores] = useState(
    criteria.map((criterion) => ({
      criterionId: criterion.id,
      score: criterion.score?.toFixed(2) ?? "",
      comments: criterion.scoreComments ?? "",
    })),
  );
  const [comments, setComments] = useState(grade?.comments ?? "");
  const totalHundredths = useMemo(
    () =>
      scores.reduce((total, item) => {
        const score = Number(item.score);
        return total + (Number.isFinite(score) ? Math.round(score * 100) : 0);
      }, 0),
    [scores],
  );

  if (readOnly) {
    return (
      <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
        <p className="text-sm font-semibold text-slate-800">
          Published result: {grade ? `${grade.score.toFixed(2)} / 100` : "Not graded"}
        </p>
        {grade ? (
          <>
            <ul className="mt-3 space-y-2">
              {grade.criterionScores.map((criterionScore) => {
                const criterion = criteria.find(
                  ({ id }) => id === criterionScore.criterionId,
                );
                return (
                  <li
                    key={criterionScore.criterionId}
                    className="flex flex-wrap justify-between gap-2 text-sm text-slate-700"
                  >
                    <span>{criterion?.title ?? "Criterion"}</span>
                    <span>
                      {criterionScore.score.toFixed(2)} /{" "}
                      {criterion?.weight.toFixed(2) ?? "—"}
                    </span>
                    {criterionScore.comments ? (
                      <p className="w-full whitespace-pre-wrap text-xs text-slate-600">
                        {criterionScore.comments}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            {grade.comments ? (
              <p className="mt-3 whitespace-pre-wrap border-t border-slate-200 pt-3 text-sm text-slate-700">
                {grade.comments}
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    );
  }

  return (
    <form action={formAction} className="mt-4 space-y-4">
      <input type="hidden" name="assessmentId" value={assessmentId} />
      <input type="hidden" name="entryId" value={entryId} />
      <input
        type="hidden"
        name="criterionScores"
        value={JSON.stringify(scores)}
      />
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-slate-800">
          Rubric scores (total { (totalHundredths / 100).toFixed(2) } / 100)
        </legend>
        {criteria.map((criterion, index) => (
          <div
            key={criterion.id}
            className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-[minmax(0,1fr)_8rem]"
          >
            <div>
              <p className="text-sm font-medium text-slate-800">
                {index + 1}. {criterion.title}
              </p>
              {criterion.description ? (
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  {criterion.description}
                </p>
              ) : null}
              <label className="mt-2 block text-xs font-medium text-slate-700">
                Criterion feedback <span className="font-normal">(optional)</span>
                <textarea
                  maxLength={1000}
                  rows={2}
                  value={scores[index].comments}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    setScores((current) =>
                      current.map((item, currentIndex) =>
                        currentIndex === index
                          ? { ...item, comments: value }
                          : item,
                      ),
                    );
                  }}
                  aria-label={`Feedback for ${criterion.title}`}
                  className={fieldClassName}
                />
              </label>
            </div>
            <label className="block text-sm font-medium text-slate-700">
              Score / {criterion.weight.toFixed(2)}
              <input
                type="number"
                min={0}
                max={criterion.weight}
                step={0.01}
                required
                value={scores[index].score}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setScores((current) =>
                    current.map((item, currentIndex) =>
                      currentIndex === index
                        ? { ...item, score: value }
                        : item,
                    ),
                  );
                }}
                aria-label={`Score for ${criterion.title}, maximum ${criterion.weight}`}
                className={fieldClassName}
              />
            </label>
          </div>
        ))}
      </fieldset>
      <label className="block text-sm font-medium text-slate-700">
        Overall feedback <span className="font-normal text-slate-500">(optional)</span>
        <textarea
          maxLength={5000}
          rows={4}
          value={comments}
          onChange={(event) => setComments(event.currentTarget.value)}
          className={fieldClassName}
        />
      </label>
      <p className="rounded-lg bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-900">
        Scores and feedback remain hidden from students until results are
        published.
      </p>
      <ActionMessage state={state} />
      <button
        type="submit"
        disabled={isPending || criteria.length === 0}
        className="rounded-lg bg-[#006b3f] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#005531] disabled:cursor-wait disabled:opacity-60"
      >
        {isPending ? "Saving grade..." : grade ? "Update grade" : "Save grade"}
      </button>
    </form>
  );
}

function ActionMessage({ state }: { state: PresentationActionState }) {
  if (state.error) {
    return (
      <p role="alert" className="rounded-lg bg-red-50 px-3 py-2.5 text-sm text-red-700">
        {state.error}
      </p>
    );
  }
  if (state.success) {
    return (
      <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800">
        {state.success}
      </p>
    );
  }
  return null;
}
