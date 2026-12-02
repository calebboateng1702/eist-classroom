"use client";

import { useActionState } from "react";
import {
  publishLearningMaterial,
  type MaterialActionState,
} from "@/app/materials/actions";

const fieldClassName =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100";

type OfferingOption = {
  id: string;
  course: { code: string; title: string };
  academicClass: { code: string };
  academicYear: { code: string };
  semester: { name: string };
};

export function PublishMaterialForm({
  offerings,
}: {
  offerings: OfferingOption[];
}) {
  const [state, formAction, isPending] = useActionState(
    publishLearningMaterial,
    {},
  );

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
      <div className="mb-5">
        <h2 className="font-semibold">Share a course resource</h2>
        <p className="mt-1 text-sm leading-5 text-slate-500">
          Add one secure HTTPS link or upload one document. Files are private
          and visible only to enrolled students and assigned staff.
        </p>
      </div>
      {offerings.length ? (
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
            Resource title
            <input
              name="title"
              required
              minLength={2}
              maxLength={160}
              className={fieldClassName}
              placeholder="e.g. Week 1 lecture notes"
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Secure link (HTTPS)
            <input
              name="externalUrl"
              type="url"
              inputMode="url"
              maxLength={2048}
              pattern="https://.*"
              className={fieldClassName}
              placeholder="https://example.edu/resource"
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Or upload a document
            <input
              type="file"
              name="file"
              accept=".pdf,.docx,.pptx,.xlsx,.txt"
              className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-semibold"
            />
            <span className="mt-1 block text-xs font-normal text-slate-500">
              PDF, DOCX, PPTX, XLSX, or TXT; maximum 10 MB.
            </span>
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Description (optional)
            <textarea
              name="description"
              maxLength={2000}
              rows={3}
              className={fieldClassName}
            />
          </label>
          <ActionMessage state={state} />
          <button
            type="submit"
            disabled={isPending}
            className="rounded-lg bg-[#006b3f] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#005531] disabled:cursor-wait disabled:opacity-60"
          >
            {isPending ? "Publishing..." : "Publish resource"}
          </button>
        </form>
      ) : (
        <p className="rounded-lg bg-slate-50 px-4 py-4 text-sm text-slate-500">
          No eligible course offerings are available. Create an offering first,
          or ask an administrator to assign you to one.
        </p>
      )}
    </section>
  );
}

function ActionMessage({ state }: { state: MaterialActionState }) {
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
