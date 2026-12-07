"use client";

import { useActionState, useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import QRCode from "qrcode";
import type { AttendanceActionState } from "@/app/attendance/actions";
import {
  closeAttendanceSession,
  createAttendanceSession,
  recordManualAttendance,
  rotateAttendanceQr,
  rotateAttendanceQrToken,
} from "@/app/attendance/actions";

const inputClassName =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-[#006b3f] focus:ring-2 focus:ring-emerald-100";

type OfferingOption = {
  id: string;
  course: { code: string; title: string };
  academicClass: { code: string; name: string };
  academicYear: { code: string };
  semester: { name: string };
};

export function CreateAttendanceForm({
  offerings,
}: {
  offerings: OfferingOption[];
}) {
  const [state, formAction, isPending] = useActionState(
    createAttendanceSession,
    {},
  );

  return (
    <section className="rounded-xl border border-[var(--line)] bg-white p-4 shadow-[0_1px_2px_rgb(20_33_26/4%)] sm:p-5">
      <div className="mb-5">
        <h2 className="font-semibold">Create attendance session</h2>
        <p className="mt-1 text-sm leading-5 text-slate-500">
          Create a time-limited session for an active course offering. Session
          times use Ghana local time (GMT).
        </p>
      </div>
      {offerings.length ? (
        <form action={formAction} className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
            Course offering
            <select
              name="courseOfferingId"
              required
              defaultValue=""
              className={inputClassName}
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
          <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
            Session title
            <input
              name="title"
              required
              minLength={2}
              maxLength={120}
              className={inputClassName}
              placeholder="e.g. Week 4 lecture"
            />
          </label>
          <div className="grid gap-4 sm:col-span-2 sm:grid-cols-2">
            <label className="block text-sm font-medium text-slate-700">
              Starts (Ghana time, GMT)
              <input
                name="startsAt"
                type="datetime-local"
                required
                className={inputClassName}
              />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Ends (Ghana time, GMT)
              <input
                name="endsAt"
                type="datetime-local"
                required
                className={inputClassName}
              />
            </label>
          </div>
          <div className="sm:col-span-2">
            <ActionMessage state={state} />
          </div>
          <button
            type="submit"
            disabled={isPending}
            className="w-fit rounded-lg bg-[#006b3f] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#005531] focus:outline-none focus:ring-2 focus:ring-[#006b3f] focus:ring-offset-2 disabled:cursor-wait disabled:opacity-60"
          >
            {isPending ? "Creating..." : "Create session"}
          </button>
          {state.qrToken ? (
            <div className="sm:col-span-2">
            <QrCodePanel
              key={state.qrToken}
              token={state.qrToken}
              expiresAt={state.qrExpiresAt}
              sessionId={state.sessionId ?? ""}
              title="Share this QR code with enrolled students"
            />
            </div>
          ) : null}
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

export function ManualAttendanceForm({
  sessionId,
  student,
  currentStatus,
}: {
  sessionId: string;
  student: {
    id: string;
    studentNumber: string;
    firstName: string;
    lastName: string;
  };
  currentStatus?: string;
}) {
  const [state, formAction, isPending] = useActionState(
    recordManualAttendance,
    {},
  );

  return (
    <form action={formAction} className="grid gap-2 border-b border-slate-100 py-3 last:border-0 sm:grid-cols-[minmax(160px,1fr)_180px_minmax(140px,1fr)_auto] sm:items-end">
      <input type="hidden" name="sessionId" value={sessionId} />
      <input type="hidden" name="studentId" value={student.id} />
      <div>
        <p className="text-sm font-medium">
          {student.firstName} {student.lastName}
        </p>
        <p className="text-xs text-slate-500">{student.studentNumber}</p>
      </div>
      <label className="text-xs font-medium text-slate-600">
        Status
        <select
          name="status"
          required
          defaultValue={currentStatus ?? "PRESENT"}
          className={inputClassName}
        >
          <option value="PRESENT">Present</option>
          <option value="LATE">Late</option>
          <option value="ABSENT">Absent</option>
          <option value="EXCUSED">Excused</option>
          <option value="PENDING_VERIFICATION">Pending verification</option>
          <option value="MANUAL_OVERRIDE">Manual override</option>
        </select>
      </label>
      <label className="text-xs font-medium text-slate-600">
        Reason
        <input
          name="reason"
          required
          minLength={3}
          maxLength={500}
          className={inputClassName}
          placeholder="Required for audit"
        />
      </label>
      <button
        type="submit"
        disabled={isPending}
        className="rounded-lg border border-slate-300 px-3 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-700 focus:ring-offset-2 disabled:cursor-wait disabled:opacity-60"
      >
        {isPending ? "Saving..." : currentStatus ? "Update" : "Record"}
      </button>
      {state.error || state.success ? (
        <div className="sm:col-span-full">
          <ActionMessage state={state} />
        </div>
      ) : null}
    </form>
  );
}

export function AttendanceSessionControls({
  sessionId,
  isOpen,
}: {
  sessionId: string;
  isOpen: boolean;
}) {
  const [rotateState, rotateAction, rotating] = useActionState(
    rotateAttendanceQr,
    {},
  );
  const [closeState, closeAction, closing] = useActionState(
    closeAttendanceSession,
    {},
  );

  return (
    <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
      {isOpen ? (
        <>
          <form action={rotateAction}>
            <input type="hidden" name="sessionId" value={sessionId} />
            <button
              type="submit"
              disabled={rotating}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              {rotating ? "Rotating..." : "Rotate QR"}
            </button>
          </form>
          <form action={closeAction}>
            <input type="hidden" name="sessionId" value={sessionId} />
            <button
              type="submit"
              disabled={closing}
              className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
            >
              {closing ? "Closing..." : "Close session"}
            </button>
          </form>
        </>
      ) : (
        <span className="text-xs text-slate-500">
          Closed — QR check-in is disabled.
        </span>
      )}
      <ActionMessage state={rotateState} />
      <ActionMessage state={closeState} />
      {rotateState.qrToken ? (
        <QrCodePanel
          key={rotateState.qrToken}
          token={rotateState.qrToken}
          expiresAt={rotateState.qrExpiresAt}
          sessionId={sessionId}
          title="New QR code — the previous code has been revoked"
        />
      ) : null}
    </div>
  );
}

function ActionMessage({ state }: { state: AttendanceActionState }) {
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

function QrCodePanel({
  token,
  expiresAt,
  sessionId,
  title,
}: {
  token: string;
  expiresAt?: string;
  sessionId: string;
  title: string;
}) {
  const [image, setImage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const [displayToken, setDisplayToken] = useState(token);
  const [displayExpiresAt, setDisplayExpiresAt] = useState(expiresAt);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const autoAttemptedForRef = useRef<string | null>(null);
  const refreshingRef = useRef(false);

  const refreshQr = useCallback(async () => {
    if (!sessionId || refreshingRef.current) return;
    refreshingRef.current = true;
    setIsRefreshing(true);
    setRefreshError(null);
    try {
      const result = await rotateAttendanceQrToken(sessionId);
      if (!result.qrToken || !result.qrExpiresAt) {
        setRefreshError(result.error ?? "Could not rotate the QR code.");
        return;
      }
      setDisplayToken(result.qrToken);
      setDisplayExpiresAt(result.qrExpiresAt);
      setCopyMessage(null);
    } catch (refreshError) {
      console.error("Could not automatically rotate the attendance QR code:", refreshError);
      setRefreshError("Could not refresh the QR code. Try refreshing it manually.");
    } finally {
      refreshingRef.current = false;
      setIsRefreshing(false);
    }
  }, [sessionId]);

  useEffect(() => {
    if (!displayExpiresAt) return;
    const updateCountdown = () => {
      const seconds = Math.max(
        0,
        Math.ceil((new Date(displayExpiresAt).getTime() - Date.now()) / 1000),
      );
      setRemainingSeconds(seconds);
      if (seconds <= 5 && autoAttemptedForRef.current !== displayExpiresAt) {
        autoAttemptedForRef.current = displayExpiresAt;
        void refreshQr();
      }
    };
    updateCountdown();
    const timer = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(timer);
  }, [displayExpiresAt, refreshQr]);

  useEffect(() => {
    let active = true;

    QRCode.toDataURL(displayToken, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 256,
    })
      .then((dataUrl) => {
        if (active) {
          setImage(dataUrl);
        }
      })
      .catch(() => {
        if (active) {
          setError("The QR image could not be generated. Try rotating the code.");
        }
      });

    return () => {
      active = false;
    };
  }, [displayToken]);

  return (
    <div className="mt-4 flex flex-col items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center">
      <div className="flex size-36 items-center justify-center rounded-lg border border-slate-200 bg-white">
        {image ? (
          <Image
            src={image}
            alt="Attendance check-in QR code"
            width={128}
            height={128}
            unoptimized
          />
        ) : error ? (
          <span role="alert" className="px-3 text-center text-xs text-red-700">
            {error}
          </span>
        ) : (
          <span className="text-xs text-slate-500">Preparing QR code...</span>
        )}
      </div>
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="mt-1 max-w-md text-xs leading-5 text-slate-500">
          Students must sign in and be enrolled in this class and academic year.
          The code is stored as a hash, expires after 30 seconds, and refreshes
          automatically while this page is open.
        </p>
        <p className="mt-2 break-all rounded bg-white px-2 py-1 font-mono text-[11px] text-slate-600">
          Manual code: {displayToken}
        </p>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(displayToken);
              setCopyMessage("Manual code copied.");
            } catch (copyError) {
              console.error("Could not copy the attendance QR token:", copyError);
              setCopyMessage(
                "Could not copy automatically. Select and copy the manual code above.",
              );
            }
          }}
          className="mt-2 text-xs font-semibold text-blue-800 underline"
        >
          Copy manual code
        </button>
        <button
          type="button"
          onClick={() => void refreshQr()}
          disabled={isRefreshing}
          className="ml-4 mt-2 text-xs font-semibold text-blue-800 underline disabled:opacity-60"
        >
          {isRefreshing ? "Refreshing…" : "Refresh QR now"}
        </button>
        {displayExpiresAt ? (
          <p className="mt-2 text-xs font-semibold text-amber-800" aria-live="off">
            Refreshing in {remainingSeconds}s
          </p>
        ) : null}
        {refreshError ? (
          <p role="alert" className="mt-2 text-xs font-medium text-red-700">
            {refreshError}
          </p>
        ) : null}
        {copyMessage ? (
          <p role="status" className="mt-1 text-xs text-slate-600">
            {copyMessage}
          </p>
        ) : null}
        {displayExpiresAt ? (
          <p className="mt-2 text-xs font-medium text-slate-600">
            Expires:{" "}
            {new Intl.DateTimeFormat("en-GH", {
              dateStyle: "medium",
              timeStyle: "short",
              timeZone: "Africa/Accra",
            }).format(new Date(displayExpiresAt))}{" "}
            (Ghana time, GMT)
          </p>
        ) : null}
      </div>
    </div>
  );
}
