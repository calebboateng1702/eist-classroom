"use client";

import { useActionState } from "react";
import {
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationActionState,
} from "@/app/notifications/actions";

export function MarkNotificationReadForm({
  notificationId,
}: {
  notificationId: string;
}) {
  const [state, formAction, isPending] = useActionState(markNotificationRead, {});
  return (
    <form action={formAction}>
      <input type="hidden" name="notificationId" value={notificationId} />
      {state.error ? (
        <p role="alert" className="mb-2 text-xs text-red-700">
          {state.error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={isPending}
        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-wait disabled:opacity-60"
      >
        {isPending ? "Saving..." : "Mark as read"}
      </button>
    </form>
  );
}

export function MarkAllNotificationsReadForm() {
  const [state, formAction, isPending] = useActionState(
    async (
      _previousState: NotificationActionState,
      _formData: FormData,
    ) => {
      void _previousState;
      void _formData;
      return markAllNotificationsRead();
    },
    {},
  );
  return (
    <form action={formAction}>
      {state.error ? (
        <p role="alert" className="mb-2 text-xs text-red-700">
          {state.error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={isPending}
        className="rounded-lg bg-[#174a7e] px-3 py-2 text-xs font-semibold text-white hover:bg-[#103b68] disabled:cursor-wait disabled:opacity-60"
      >
        {isPending ? "Updating..." : "Mark all as read"}
      </button>
    </form>
  );
}
