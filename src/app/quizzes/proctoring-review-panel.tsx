"use client";

import Image from "next/image";
import { useState } from "react";
import { ProctoringSnapshotReviewForm } from "@/app/quizzes/forms";

type Snapshot = {
  id: string;
  capturedAt: string;
  analysisStatus: "PENDING" | "SUCCEEDED" | "FAILED";
  flags: unknown;
  reviewedAt: string | null;
  reviewOutcome: "NO_CONCERN" | "NEEDS_FOLLOW_UP" | "INCONCLUSIVE" | null;
  reviewNote: string | null;
  reviewedBy: { firstName: string; lastName: string } | null;
};

function readFlags(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const flags = value as Record<string, unknown>;
  const keys = ["extraPerson", "secondDevice", "cameraBlocked", "notInFrame"] as const;
  if (!keys.every((key) => typeof flags[key] === "boolean")) return null;
  return flags as Record<(typeof keys)[number], boolean>;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Accra",
  }).format(new Date(value));
}

export function LazyProctoringReviewPanel({
  sessionId,
}: {
  sessionId: string;
}) {
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [webcamUnavailableEvents, setWebcamUnavailableEvents] = useState<{ id: string; createdAt: string }[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function loadSnapshots() {
    if (loaded || loading) return;
    setLoading(true);
    setError("");
    try {
      const response = await fetch(
        `/api/quizzes/attempt/${sessionId}/proctoring-review`,
        { cache: "no-store" },
      );
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Webcam review data could not be loaded.",
        );
      }
      setSnapshots(Array.isArray(payload?.snapshots) ? payload.snapshots : []);
      setWebcamUnavailableEvents(Array.isArray(payload?.webcamUnavailableEvents) ? payload.webcamUnavailableEvents : []);
      setLoaded(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Webcam review data could not be loaded.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <details
      className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-4"
      onToggle={(event) => {
        if (event.currentTarget.open) void loadSnapshots();
      }}
    >
      <summary className="cursor-pointer text-sm font-semibold text-amber-950">
        Webcam review signals
        <span className="ml-2 text-xs font-normal text-amber-800">
          Open to load snapshots and review signals
        </span>
      </summary>
      <p className="mt-2 text-xs leading-5 text-amber-900">
        AI flags are advisory, not proof. Verify each signal yourself; webcam availability and
        these flags never change grades automatically. Snapshots are not available during an
        active attempt.
      </p>

      {loading ? (
        <p role="status" className="mt-3 text-sm text-amber-900">Loading webcam review records…</p>
      ) : null}
      {error ? (
        <div className="mt-3 rounded-lg border border-red-200 bg-white p-3">
          <p role="alert" className="text-sm text-red-700">{error}</p>
          <button type="button" onClick={() => void loadSnapshots()} className="mt-2 text-sm font-semibold text-[#006b3f]">
            Try again
          </button>
        </div>
      ) : null}

      {loaded && snapshots.length === 0 ? (
        <p className="mt-3 rounded-lg bg-white p-3 text-sm text-slate-700">
          No retained snapshots require review for this attempt.
        </p>
      ) : null}

      {snapshots.map((snapshot) => {
        const flags = readFlags(snapshot.flags);
        const labels = [
          ["extraPerson", "Extra person"],
          ["secondDevice", "Second device"],
          ["cameraBlocked", "Camera blocked"],
          ["notInFrame", "No person in frame"],
        ] as const;
        const activeFlags = flags
          ? labels.filter(([key]) => flags[key]).map(([, label]) => label)
          : [];

        return (
          <article key={snapshot.id} className="mt-3 rounded-lg border border-amber-200 bg-white p-3">
            <div className="flex flex-col gap-3 sm:flex-row">
              <a
                href={`/api/quizzes/attempt/${sessionId}/proctoring/${snapshot.id}`}
                target="_blank"
                rel="noreferrer"
                className="block w-full max-w-48"
              >
                <Image
                  src={`/api/quizzes/attempt/${sessionId}/proctoring/${snapshot.id}`}
                  alt={`Webcam snapshot captured ${formatDate(snapshot.capturedAt)}`}
                  width={192}
                  height={108}
                  unoptimized
                  className="aspect-video w-full rounded-md bg-slate-100 object-cover"
                />
              </a>
              <div className="text-sm">
                <p className="font-medium text-slate-800">{formatDate(snapshot.capturedAt)}</p>
                <p className="mt-1 text-xs text-slate-600">
                  {snapshot.analysisStatus === "PENDING"
                    ? "AI analysis pending"
                    : snapshot.analysisStatus === "FAILED"
                      ? "AI analysis unavailable"
                      : activeFlags.length
                        ? `AI signal: ${activeFlags.join(", ")}`
                        : "No AI signals"}
                </p>
                {snapshot.reviewedAt ? (
                  <p className="mt-1 text-xs text-slate-500">
                    Reviewed{snapshot.reviewedBy ? ` by ${snapshot.reviewedBy.firstName} ${snapshot.reviewedBy.lastName}` : ""}
                    {" · "}{snapshot.reviewOutcome?.replaceAll("_", " ")}
                  </p>
                ) : null}
              </div>
            </div>
            <ProctoringSnapshotReviewForm
              sessionId={sessionId}
              snapshotId={snapshot.id}
              outcome={snapshot.reviewOutcome}
              note={snapshot.reviewNote ?? ""}
            />
          </article>
        );
      })}

      {webcamUnavailableEvents.map((event) => (
        <p key={event.id} className="mt-3 rounded-lg bg-white p-3 text-sm text-slate-700">
          Webcam unavailable. This event is not used to grade the attempt. · {formatDate(event.createdAt)}
        </p>
      ))}
    </details>
  );
}
