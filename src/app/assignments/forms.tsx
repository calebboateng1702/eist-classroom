"use client";

import { useActionState } from "react";
import {
  createAssignment,
  gradeAssignmentSubmission,
  publishAssignment,
  saveAssignmentSubmission,
  type AssignmentActionState,
} from "@/app/assignments/actions";

const fieldClassName =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100";

type OfferingOption = {
  id: string;
  course: { code: string; title: string };
  academicClass: { code: string };
  academicYear: { code: string };
  semester: { name: string };
};

export function CreateAssignmentForm({
  offerings,
}: {
  offerings: OfferingOption[];
}) {
  const [state, formAction, isPending] = useActionState(createAssignment, {});

  if (!offerings.length) {
    return (
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="font-semibold">Create assignment</h2>
        <p className="mt-2 text-sm text-slate-500">
          No eligible course offerings are available. Create an offering first,
          or ask an administrator to assign you to one.
        </p>
      </section>
    );
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
      <div className="mb-5">
        <h2 className="font-semibold">Create assignment</h2>
        <p className="mt-1 text-sm leading-5 text-slate-500">
          Assignments use Ghana local time (GMT). File uploads are not enabled
          until secure file storage is configured.
        </p>
      </div>
      <form action={formAction} className="space-y-4">
        <label className="block text-sm font-medium text-slate-700">
          Course offering
          <select
            name="courseOfferingId"
            required
            defaultValue=""
            className={fieldClassName}
          >
            <option value="" disabled>
              Select a course offering
            </option>
            {offerings.map((offering) => (
              <option key={offering.id} value={offering.id}>
                {offering.course.code} — {offering.academicClass.code},{" "}
                {offering.academicYear.code}, {offering.semester.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Title
          <input
            name="title"
            required
            minLength={2}
            maxLength={160}
            className={fieldClassName}
          />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Instructions
          <textarea
            name="instructions"
            required
            minLength={5}
            maxLength={10000}
            rows={5}
            className={fieldClassName}
          />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700">
            Maximum score
            <input
              name="maxScore"
              type="number"
              min="0.01"
              max="100000"
              step="0.01"
              defaultValue="100"
              required
              className={fieldClassName}
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Due date (Ghana time, GMT)
            <input name="dueAt" type="datetime-local" className={fieldClassName} />
          </label>
        </div>
        <label className="flex items-start gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            name="publishNow"
            className="mt-1 accent-[#174a7e]"
          />
          <span>
            <span className="block font-medium">Publish immediately</span>
            <span className="block text-xs text-slate-500">
              Otherwise this assignment remains a private draft.
            </span>
          </span>
        </label>
        <ActionMessage state={state} />
        <button
          type="submit"
          disabled={isPending}
          className="rounded-lg bg-[#174a7e] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#103b68] disabled:cursor-wait disabled:opacity-60"
        >
          {isPending ? "Saving..." : "Save assignment"}
        </button>
      </form>
    </section>
  );
}

export function PublishAssignmentButton({
  assignmentId,
}: {
  assignmentId: string;
}) {
  const [state, formAction, isPending] = useActionState(publishAssignment, {});

  return (
    <div className="mt-4">
      <form action={formAction}>
        <input type="hidden" name="assignmentId" value={assignmentId} />
        <button
          type="submit"
          disabled={isPending}
          className="rounded-lg bg-[#174a7e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#103b68] disabled:opacity-60"
        >
          {isPending ? "Publishing..." : "Publish to students"}
        </button>
      </form>
      <div className="mt-2">
        <ActionMessage state={state} />
      </div>
    </div>
  );
}

export function StudentSubmissionForm({
  assignmentId,
  status,
  content,
  submissionId,
  fileName,
}: {
  assignmentId: string;
  status?: string;
  content?: string | null;
  submissionId?: string;
  fileName?: string | null;
}) {
  const [state, formAction, isPending] = useActionState(
    saveAssignmentSubmission,
    {},
  );
  const locked = status === "GRADED";

  return (
    <form action={formAction} className="mt-4 space-y-3">
      <input type="hidden" name="assignmentId" value={assignmentId} />
      <label className="block text-sm font-medium text-slate-700">
        Your written response
        <textarea
          name="content"
          maxLength={50000}
          rows={6}
          defaultValue={content ?? ""}
          disabled={locked}
          className={fieldClassName}
          placeholder="Write your response here..."
        />
      </label>
      {fileName && submissionId ? (
        <p className="text-sm text-slate-600">
          Current document:{" "}
          <a
            href={`/api/private-documents/submission/${submissionId}`}
            className="font-medium text-blue-800 underline"
          >
            {fileName}
          </a>
        </p>
      ) : null}
      {locked ? (
        <p className="text-xs text-slate-500">
          This submission has been graded. Contact your instructor if you need a
          revision.
        </p>
      ) : (
        <>
          <label className="block text-sm font-medium text-slate-700">
            Attach a document (optional)
            <input
              type="file"
              name="file"
              accept=".pdf,.docx,.pptx,.xlsx,.txt"
              disabled={isPending}
              className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-semibold"
            />
            <span className="mt-1 block text-xs font-normal text-slate-500">
              PDF, DOCX, PPTX, XLSX, or TXT; maximum 10 MB. Attach a file or
              write a response.
            </span>
          </label>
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
              className="rounded-lg bg-[#174a7e] px-3 py-2 text-sm font-semibold text-white hover:bg-[#103b68] disabled:opacity-60"
            >
              {isPending ? "Saving..." : "Submit assignment"}
            </button>
          </div>
        </>
      )}
      <ActionMessage state={state} />
    </form>
  );
}

export function GradeSubmissionForm({
  submissionId,
  maxScore,
  score,
  comments,
}: {
  submissionId: string;
  maxScore: number;
  score?: number | null;
  comments?: string | null;
}) {
  const [state, formAction, isPending] = useActionState(
    gradeAssignmentSubmission,
    {},
  );

  return (
    <form action={formAction} className="mt-4 grid gap-3 sm:grid-cols-[150px_minmax(0,1fr)_auto] sm:items-end">
      <input type="hidden" name="submissionId" value={submissionId} />
      <label className="block text-sm font-medium text-slate-700">
        Score / {maxScore}
        <input
          name="score"
          type="number"
          min="0"
          max={maxScore}
          step="0.01"
          defaultValue={score ?? ""}
          required
          className={fieldClassName}
        />
      </label>
      <label className="block text-sm font-medium text-slate-700">
        Feedback
        <textarea
          name="comments"
          maxLength={5000}
          rows={2}
          defaultValue={comments ?? ""}
          className={fieldClassName}
        />
      </label>
      <button
        type="submit"
        disabled={isPending}
        className="rounded-lg bg-[#174a7e] px-3 py-2.5 text-sm font-semibold text-white hover:bg-[#103b68] disabled:opacity-60"
      >
        {isPending ? "Saving..." : "Save grade"}
      </button>
      <div className="sm:col-span-full">
        <ActionMessage state={state} />
      </div>
    </form>
  );
}

function ActionMessage({ state }: { state: AssignmentActionState }) {
  if (state.error) {
    return (
      <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
        {state.error}
      </p>
    );
  }

  if (state.success) {
    return (
      <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
        {state.success}
      </p>
    );
  }

  return null;
}
