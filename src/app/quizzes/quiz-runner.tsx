"use client";
import { IntegrityMonitor } from "@/app/quizzes/integrity-monitor";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  VideoAnswerRecorder,
  type VideoAnswerState,
} from "@/app/quizzes/video-answer-recorder";
import { VIDEO_UPLOAD_GRACE_SECONDS } from "@/lib/quiz-answer-policy";

export type RunnerQuestion = {
  questionIndex: number;
  attemptId: string;
  deadlineAt: string;
  durationSeconds: number;
  question: {
    prompt: string;
    type: string;
    options: Array<{ id: string; text: string }>;
  };
};

type Props = {
  sessionId: string;
  totalQuestions: number;
  initial: RunnerQuestion;
  /** Server time when the page was rendered, used to correct clock skew. */
  serverNow: string;
};

const OPTION_COLORS = [
  "from-rose-500 to-rose-600 hover:from-rose-400 hover:to-rose-500",
  "from-[#006b3f] to-[#004b2b] hover:from-[#005531] hover:to-[#00381f]",
  "from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400",
  "from-emerald-500 to-green-600 hover:from-emerald-400 hover:to-green-500",
];

const TEXT_SAVE_DELAY_MS = 700;
const RETRY_DELAY_MS = 2000;

export function QuizRunner({
  sessionId,
  totalQuestions,
  initial,
  serverNow,
}: Props) {
  const router = useRouter();
  const [current, setCurrent] = useState<RunnerQuestion>(initial);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [answerText, setAnswerText] = useState("");
  const [videoStatus, setVideoStatus] = useState<VideoAnswerState>("empty");
  const [remainingSeconds, setRemainingSeconds] = useState(
    initial.durationSeconds,
  );
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [retryTick, setRetryTick] = useState(0);

  const clockOffsetRef = useRef(0);
  const submittingRef = useRef(false);
  const latestRef = useRef({ current, selectedIds, answerText });
  const saveStateRef = useRef({ inFlight: false, dirty: false });
  const savedDraftRef = useRef("");

  const isVideo = current.question.type === "VIDEO_ANSWER";
  const isShortAnswer = current.question.type === "SHORT_ANSWER";
  const deadlineMs = new Date(current.deadlineAt).getTime();

  useEffect(() => {
    latestRef.current = { current, selectedIds, answerText };
  });

  const getServerNow = useCallback(
    () => Date.now() + clockOffsetRef.current,
    [],
  );

  // Correct for a wrong device clock using the server's time.
  useEffect(() => {
    clockOffsetRef.current = new Date(serverNow).getTime() - Date.now();
  }, [serverNow]);

  useEffect(() => {
    const tick = () =>
      setRemainingSeconds(
        Math.max(0, Math.ceil((deadlineMs - getServerNow()) / 1000)),
      );
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [deadlineMs, getServerNow]);

  // ---- Draft autosave: keeps the unsubmitted selection safe on the server ----
  const flushDraft = useCallback(async () => {
    const state = saveStateRef.current;
    if (state.inFlight) {
      state.dirty = true;
      return;
    }
    state.inFlight = true;
    try {
      do {
        state.dirty = false;
        const {
          current: view,
          selectedIds: ids,
          answerText: text,
        } = latestRef.current;
        const body = JSON.stringify({
          attemptId: view.attemptId,
          optionIds: ids,
          answerText: text,
        });
        if (body === savedDraftRef.current) break;
        const response = await fetch(
          `/api/quizzes/attempt/${sessionId}/draft`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body,
          },
        );

        const result = await response.json().catch(() => null);

        if (response.ok && result?.saved === true) {
          savedDraftRef.current = body;
          setError("");
        } else {
          setError("Your latest answer could not be saved. Please try again.");
        }
      } while (state.dirty);
    } catch {
      setError(
        "Connection problem. Your latest answer may not have been saved.",
      );
    } finally {
      state.inFlight = false;
    }
  }, [sessionId]);

  useEffect(() => {
    if (isVideo || submitting || completed) return;
    if (getServerNow() >= deadlineMs) return;
    const delay = isShortAnswer ? TEXT_SAVE_DELAY_MS : 0;
    const timer = window.setTimeout(() => void flushDraft(), delay);
    return () => window.clearTimeout(timer);
  }, [
    selectedIds,
    answerText,
    isVideo,
    isShortAnswer,
    submitting,
    completed,
    deadlineMs,
    flushDraft,
    getServerNow,
  ]);

  useEffect(() => {
    const flushOnHide = () => {
      if (document.visibilityState === "hidden") void flushDraft();
    };
    document.addEventListener("visibilitychange", flushOnHide);
    window.addEventListener("pagehide", flushOnHide);
    return () => {
      document.removeEventListener("visibilitychange", flushOnHide);
      window.removeEventListener("pagehide", flushOnHide);
    };
  }, [flushDraft]);

  // ---- Submission ----
  const submit = useCallback(
    async (automatic: boolean) => {
      if (submittingRef.current) return;
      submittingRef.current = true;
      setSubmitting(true);
      setError("");

      const {
        current: view,
        selectedIds: ids,
        answerText: text,
      } = latestRef.current;
      const scheduleRetry = () =>
        window.setTimeout(
          () => setRetryTick((tick) => tick + 1),
          RETRY_DELAY_MS,
        );

      try {
        const response = await fetch(
          `/api/quizzes/attempt/${sessionId}/answer`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({
              questionIndex: view.questionIndex,
              optionIds: ids,
              answerText: text,
            }),
          },
        );
        const payload = await response.json().catch(() => null);

        if (response.ok && payload) {
          if (payload.isComplete) {
            setCompleted(true);
            router.refresh();
            return;
          }
          if (payload.next) {
            if (typeof payload.serverNow === "string") {
              clockOffsetRef.current =
                new Date(payload.serverNow).getTime() - Date.now();
            }
            setNotice(
              payload.timedOut
                ? "Time ran out on the previous question and no answer was selected, so it was recorded as unanswered."
                : payload.autoSubmitted
                  ? "Time ran out on the previous question. The answer you had selected was submitted automatically."
                  : "",
            );
            savedDraftRef.current = "";
            setSelectedIds([]);
            setAnswerText("");
            setVideoStatus("empty");
            setCurrent(payload.next as RunnerQuestion);
            return;
          }
        }
        if (response.status === 409 && payload?.code === "ALREADY_HANDLED") {
          // The server already recorded this question: resync from it.
          router.refresh();
          return;
        }
        if (response.status === 409 && payload?.code === "VIDEO_PENDING") {
          setNotice(
            "Time is up. Finishing your video upload — keep this page open.",
          );
          scheduleRetry();
          return;
        }
        if (response.status === 401) {
          router.replace("/login?reason=session-ended");
          return;
        }
        setError(
          typeof payload?.error === "string"
            ? payload.error
            : "Your answer could not be saved. Please try again.",
        );
        if (automatic) scheduleRetry();
      } catch {
        setError("Connection problem. Your answer is safe and we will retry.");
        if (automatic) scheduleRetry();
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
    },
    [router, sessionId],
  );

  // Time is up: the browser triggers the submission, the server decides.
  useEffect(() => {
    if (remainingSeconds > 0 || completed) return;
    const stillFinishingVideo =
      isVideo &&
      (videoStatus === "recording" || videoStatus === "uploading") &&
      getServerNow() <= deadlineMs + VIDEO_UPLOAD_GRACE_SECONDS * 1000;
    if (stillFinishingVideo) return;
    const timer = window.setTimeout(() => void submit(true), 0);
    return () => window.clearTimeout(timer);
  }, [
    remainingSeconds,
    completed,
    isVideo,
    videoStatus,
    deadlineMs,
    retryTick,
    submit,
    getServerNow,
  ]);

  const finishingUpload =
    remainingSeconds === 0 && isVideo && videoStatus === "uploading";
  const locked = submitting || completed;
  const typeLabel = isShortAnswer
    ? "Write your answer"
    : isVideo
      ? "Record your answer"
      : "Choose your answer";

  if (completed) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="rounded-2xl border border-white/15 bg-white/10 px-5 py-8 text-center text-white"
      >
        <p className="text-lg font-extrabold">Your quiz is complete.</p>
        <p className="mt-1 text-sm">Loading your results…</p>
      </div>
    );
  }

  return (
    <>
      <IntegrityMonitor sessionId={sessionId} />

      <div className="mb-6 flex justify-end">
        <p className="rounded-full border border-white/15 bg-white/10 px-4 py-2 text-sm font-bold text-white/90">
          Question {current.questionIndex + 1} of {totalQuestions}
        </p>
      </div>
      <div
        className="mb-5 h-2 overflow-hidden rounded-full bg-white/15"
        role="progressbar"
        aria-label="Quiz progress"
        aria-valuemin={0}
        aria-valuemax={totalQuestions}
        aria-valuenow={current.questionIndex + 1}
      >
        <div
          className="h-full rounded-full bg-[#d6ad2b] transition-[width]"
          style={{
            width: `${((current.questionIndex + 1) / totalQuestions) * 100}%`,
          }}
        />
      </div>
      {notice ? (
        <p
          role="status"
          className="mb-4 rounded-xl border border-amber-200/30 bg-amber-300/10 px-4 py-3 text-sm text-amber-100"
        >
          {notice}
        </p>
      ) : null}
      <div className="rounded-3xl border border-white/10 bg-white/[0.07] p-5 shadow-2xl backdrop-blur sm:p-8">
        <div className="rounded-2xl bg-white p-5 text-[#17213d] shadow-inner sm:p-8">
          <p className="mb-3 text-xs font-extrabold uppercase tracking-[0.16em] text-[#005531]">
            Your question
          </p>
          <div className="whitespace-pre-wrap text-xl font-extrabold leading-snug sm:text-2xl">
            {current.question.prompt}
          </div>
        </div>
        <div key={current.attemptId} className="mt-7 space-y-6">
          <div className="flex items-center justify-between gap-4">
            <p className="text-sm font-medium text-white/75">{typeLabel}</p>
            <p
              aria-live="off"
              className={`rounded-full border px-4 py-2 text-sm font-bold tabular-nums ${
                remainingSeconds <= 10
                  ? "border-rose-300/50 bg-rose-400/15 text-rose-100"
                  : "border-white/15 bg-white/10 text-white"
              }`}
            >
              {Math.floor(remainingSeconds / 60)}:
              {String(remainingSeconds % 60).padStart(2, "0")}
            </p>
          </div>
          <div
            className="h-2 overflow-hidden rounded-full bg-white/15"
            role="progressbar"
            aria-label="Time remaining"
            aria-valuemin={0}
            aria-valuemax={current.durationSeconds}
            aria-valuenow={Math.min(remainingSeconds, current.durationSeconds)}
          >
            <div
              className={`h-full rounded-full transition-[width] duration-300 ${
                remainingSeconds <= 10 ? "bg-rose-400" : "bg-[#d6ad2b]"
              }`}
              style={{
                width: `${Math.min(100, (remainingSeconds / current.durationSeconds) * 100)}%`,
              }}
            />
          </div>

          {isVideo ? (
            <VideoAnswerRecorder
              key={current.attemptId}
              sessionId={sessionId}
              questionIndex={current.questionIndex}
              maxDurationSeconds={current.durationSeconds}
              getServerNow={getServerNow}
              deadlineAtMs={deadlineMs}
              onStatusChange={setVideoStatus}
            />
          ) : (
            <fieldset
              disabled={locked || remainingSeconds === 0}
              className={
                isShortAnswer ? "space-y-3" : "grid gap-3 sm:grid-cols-2"
              }
            >
              <legend className="sr-only">
                {isShortAnswer ? "Write your answer" : "Answer options"}
              </legend>
              {isShortAnswer ? (
                <>
                  <label
                    htmlFor={`theory-answer-${current.questionIndex}`}
                    className="block text-sm font-medium text-white/85"
                  >
                    Write your answer. Your lecturer will review and grade it.
                  </label>
                  <textarea
                    id={`theory-answer-${current.questionIndex}`}
                    value={answerText}
                    onChange={(event) => setAnswerText(event.target.value)}
                    maxLength={5000}
                    rows={6}
                    aria-required="true"
                    placeholder="Enter your answer..."
                    className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none focus:ring-4 focus:ring-white/40"
                  />
                </>
              ) : (
                current.question.options.map((option, index) => {
                  const selected = selectedIds.includes(option.id);
                  const multiple = current.question.type === "MULTIPLE_SELECT";
                  return (
                    <label
                      key={option.id}
                      className={`group relative flex min-h-24 cursor-pointer items-center gap-4 overflow-hidden rounded-2xl bg-gradient-to-br p-5 text-left text-white shadow-lg transition duration-200 hover:-translate-y-0.5 hover:shadow-xl focus-within:ring-4 focus-within:ring-white/60 ${
                        OPTION_COLORS[index % OPTION_COLORS.length]
                      } ${selected ? "ring-4 ring-white ring-offset-2 ring-offset-[#00381f]" : ""} ${
                        locked ? "cursor-default opacity-70" : ""
                      }`}
                    >
                      <input
                        type={multiple ? "checkbox" : "radio"}
                        name={`answer-${current.questionIndex}`}
                        checked={selected}
                        onChange={(event) => {
                          if (multiple) {
                            setSelectedIds((ids) =>
                              event.target.checked
                                ? [...ids, option.id]
                                : ids.filter((id) => id !== option.id),
                            );
                          } else {
                            setSelectedIds([option.id]);
                          }
                        }}
                        className="sr-only"
                      />
                      <span
                        aria-hidden="true"
                        className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-black/15 text-sm font-black"
                      >
                        {String.fromCharCode(65 + index)}
                      </span>
                      <span className="text-base font-bold leading-6 sm:text-lg">
                        {option.text}
                      </span>
                    </label>
                  );
                })
              )}
            </fieldset>
          )}

          {error ? (
            <p
              role="alert"
              className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              {error}
            </p>
          ) : null}
          {finishingUpload ? (
            <p
              role="status"
              className="rounded-xl border border-amber-200/30 bg-amber-300/10 px-4 py-3 text-sm text-amber-100"
            >
              Time is up. Your recorded video is still uploading and will be
              submitted automatically. Keep this page open (up to{" "}
              {VIDEO_UPLOAD_GRACE_SECONDS} seconds).
            </p>
          ) : null}
          {remainingSeconds === 0 && !finishingUpload && submitting ? (
            <p role="status" className="text-sm text-white/80">
              Time is up. Submitting what you selected…
            </p>
          ) : null}

          <button
            type="button"
            onClick={() => void submit(false)}
            disabled={
              locked ||
              remainingSeconds === 0 ||
              (isVideo && videoStatus !== "ready")
            }
            className="w-full rounded-xl bg-white px-5 py-4 text-base font-extrabold text-[#142044] shadow-lg transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:min-w-48"
          >
            {submitting
              ? "Saving…"
              : isShortAnswer
                ? "Submit answer"
                : isVideo
                  ? "Submit video answer"
                  : "Lock in answer"}
          </button>
        </div>
      </div>
    </>
  );
}
