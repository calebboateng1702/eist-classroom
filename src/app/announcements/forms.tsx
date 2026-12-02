"use client";

import { useActionState } from "react";
import {
  createAnnouncement,
  publishAnnouncement,
  type AnnouncementActionState,
} from "@/app/announcements/actions";

const fieldClassName =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100";

type OfferingOption = {
  id: string;
  course: { code: string; title: string };
  academicClass: { code: string };
  academicYear: { code: string };
  semester: { name: string };
};

export function CreateAnnouncementForm({
  offerings,
  canManageAll,
}: {
  offerings: OfferingOption[];
  canManageAll: boolean;
}) {
  const [state, formAction, isPending] = useActionState(createAnnouncement, {});

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
      <div className="mb-5">
        <h2 className="font-semibold">Create an announcement</h2>
        <p className="mt-1 text-sm leading-5 text-slate-500">
          Save a draft first. Publishing sends an in-app notification to active
          students in the selected audience.
        </p>
      </div>
      {offerings.length || canManageAll ? (
        <form action={formAction} className="space-y-4">
          <label className="block text-sm font-medium text-slate-700">
            Audience
            <select
              name="targetType"
              required
              defaultValue="offering"
              className={fieldClassName}
            >
              {offerings.length ? (
                <option value="offering">A course offering</option>
              ) : null}
              {canManageAll ? (
                <option value="institution">All active students</option>
              ) : null}
            </select>
          </label>
          {offerings.length ? (
            <label className="block text-sm font-medium text-slate-700">
              Course offering
              <select
                name="courseOfferingId"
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
              <span className="mt-1 block text-xs font-normal text-slate-500">
                The offering is ignored when the audience is institution-wide.
              </span>
            </label>
          ) : (
            <input type="hidden" name="courseOfferingId" value="" />
          )}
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
            Message
            <textarea
              name="content"
              required
              minLength={5}
              maxLength={10000}
              rows={5}
              className={fieldClassName}
            />
          </label>
          <ActionMessage state={state} />
          <button
            type="submit"
            disabled={isPending}
            className="rounded-lg bg-[#006b3f] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#005531] disabled:cursor-wait disabled:opacity-60"
          >
            {isPending ? "Saving..." : "Save draft"}
          </button>
        </form>
      ) : (
        <p className="rounded-lg bg-slate-50 px-4 py-4 text-sm text-slate-500">
          No eligible assigned course offerings are available.
        </p>
      )}
    </section>
  );
}

export function PublishAnnouncementForm({ announcementId }: { announcementId: string }) {
  const [state, formAction, isPending] = useActionState(publishAnnouncement, {});
  return (
    <form action={formAction} className="mt-3">
      <input type="hidden" name="announcementId" value={announcementId} />
      <ActionMessage state={state} />
      <button
        type="submit"
        disabled={isPending}
        className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-60"
      >
        {isPending ? "Publishing..." : "Publish"}
      </button>
    </form>
  );
}

function ActionMessage({ state }: { state: AnnouncementActionState }) {
  if (state.error) {
    return (
      <p role="alert" className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
        {state.error}
      </p>
    );
  }
  if (state.success) {
    return (
      <p role="status" className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
        {state.success}
      </p>
    );
  }
  return null;
}
