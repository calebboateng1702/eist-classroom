"use client";

import { useActionState } from "react";
import {
  respondToCourseFeedback,
  submitCourseFeedback,
  type FeedbackActionState,
} from "@/app/feedback/actions";

type OfferingOption = {
  id: string;
  course: { code: string; title: string };
  staff: { id: string; firstName: string; lastName: string }[];
};

export function CourseFeedbackForm({ offering }: { offering: OfferingOption }) {
  const [state, action, pending] = useActionState<FeedbackActionState, FormData>(
    submitCourseFeedback,
    {},
  );
  return (
    <form action={action} className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <input type="hidden" name="courseOfferingId" value={offering.id} />
      <label className="block text-sm font-medium text-slate-700">
        Send to
        <select
          name="recipientUserId"
          defaultValue=""
          className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">Course teaching team</option>
          {offering.staff.map((member) => (
            <option key={member.id} value={member.id}>
              {member.firstName} {member.lastName}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm font-medium text-slate-700">
        Your feedback
        <textarea
          name="message"
          required
          minLength={10}
          maxLength={5000}
          rows={4}
          className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          aria-describedby={`feedback-privacy-${offering.id}`}
        />
      </label>
      <p id={`feedback-privacy-${offering.id}`} className="text-xs text-slate-500">
        Feedback is not anonymous. Your name is visible to the course staff.
      </p>
      {state.error ? <p role="alert" className="text-sm text-red-700">{state.error}</p> : null}
      {state.success ? <p role="status" className="text-sm text-green-800">{state.success}</p> : null}
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-[#006b3f] px-4 py-2 text-sm font-semibold text-white hover:bg-[#005531] disabled:opacity-60"
      >
        {pending ? "Sending…" : "Send feedback"}
      </button>
    </form>
  );
}

export function CourseFeedbackResponseForm({ feedbackId }: { feedbackId: string }) {
  const [state, action, pending] = useActionState<FeedbackActionState, FormData>(
    respondToCourseFeedback,
    {},
  );
  return (
    <form action={action} className="mt-4 space-y-3 border-t border-slate-100 pt-4">
      <input type="hidden" name="feedbackId" value={feedbackId} />
      <label className="block text-sm font-medium text-slate-700">
        Response
        <textarea
          name="response"
          required
          minLength={2}
          maxLength={5000}
          rows={3}
          className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
      </label>
      {state.error ? <p role="alert" className="text-sm text-red-700">{state.error}</p> : null}
      {state.success ? <p role="status" className="text-sm text-green-800">{state.success}</p> : null}
      <button
        type="submit"
        disabled={pending}
        className="rounded-md border border-[#006b3f] px-4 py-2 text-sm font-semibold text-[#006b3f] hover:bg-[#eff8f2] disabled:opacity-60"
      >
        {pending ? "Saving…" : "Respond"}
      </button>
    </form>
  );
}
