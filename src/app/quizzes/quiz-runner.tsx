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

type AnswerState = {
  current: RunnerQuestion;
  selectedIds: string[];
  answerText: string;
};

type DraftSaveState = {
  dirty: boolean;
  promise: Promise<void> | null;
};

const OPTION_COLORS = [
  "from-rose-500 to-rose-600 hover:from-rose-400 hover:to-rose-500",
  "from-[#006b3f] to-[#004b2b] hover:from-[#005531] hover:to-[#00381f]",
  "from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400",
  "from-emerald-500 to-green-600 hover:from-emerald-400 hover:to-green-500",
];

const TEXT_SAVE_DELAY_MS = 700;
const DEADLINE_SAVE_BUFFER_MS = 250;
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

  // Always keep the latest answer available synchronously.
  const latestRef = useRef<AnswerState>({
    current: initial,
    selectedIds: [],
    answerText: "",
  });

  // Serialises draft saves so older requests cannot be followed
  // by newer requests in the wrong order.
  const saveStateRef = useRef<DraftSaveState>({
    dirty: false,
    promise: null,
  });

  const savedDraftRef = useRef("");

  const isVideo = current.question.type === "VIDEO_ANSWER";
  const isShortAnswer = current.question.type === "SHORT_ANSWER";
  const deadlineMs = new Date(current.deadlineAt).getTime();

  const getServerNow = useCallback(
    () => Date.now() + clockOffsetRef.current,
    [],
  );

  // Keep state and the synchronous answer reference aligned.
  useEffect(() => {
    latestRef.current = {
      current,
      selectedIds,
      answerText,
    };
  }, [current, selectedIds, answerText]);

  // Correct for a wrong device clock using the server's time.
  useEffect(() => {
    clockOffsetRef.current = new Date(serverNow).getTime() - Date.now();
  }, [serverNow]);

  // Countdown.
  useEffect(() => {
    const tick = () => {
      setRemainingSeconds(
        Math.max(0, Math.ceil((deadlineMs - getServerNow()) / 1000)),
      );
    };

    tick();

    const timer = window.setInterval(tick, 250);

    return () => window.clearInterval(timer);
  }, [deadlineMs, getServerNow]);

  // ---------------------------------------------------------
  // Draft autosave
  // ---------------------------------------------------------

  const flushDraft = useCallback(async () => {
    const state = saveStateRef.current;

    // A save is already running. Mark it dirty so that the
    // running save cycle sends the latest answer afterwards.
    if (state.promise) {
      state.dirty = true;
      return state.promise;
    }

    const task = (async () => {
      try {
        do {
          state.dirty = false;

          const {
            current: view,
            selectedIds: ids,
            answerText: text,
          } = latestRef.current;

          const viewDeadline = new Date(view.deadlineAt).getTime();

          // Never start a new draft request after the deadline.
          if (getServerNow() >= viewDeadline) {
            break;
          }

          const body = JSON.stringify({
            attemptId: view.attemptId,
            optionIds: ids,
            answerText: text,
          });

          // This exact answer has already been saved.
          if (body === savedDraftRef.current) {
            continue;
          }

          const response = await fetch(
            `/api/quizzes/attempt/${sessionId}/draft`,
            {
              method: "PUT",
              headers: {
                "Content-Type": "application/json",
              },
              credentials: "same-origin",
              body,
            },
          );

          const result = await response.json().catch(() => null);

          if (response.ok && result?.saved === true) {
            savedDraftRef.current = body;
            setError("");
          } else {
            setError(
              "Your latest answer could not be saved. Please try again.",
            );
          }
        } while (state.dirty);
      } catch {
        setError(
          "Connection problem. Your latest answer may not have been saved.",
        );
      }
    })();

    state.promise = task;

    try {
      await task;
    } finally {
      state.promise = null;
    }
  }, [sessionId, getServerNow]);

  // Autosave selections immediately. For written answers, debounce
  // normal typing but bring the final save forward near the deadline.
  useEffect(() => {
    if (isVideo || submitting || completed) return;

    const now = getServerNow();

    if (now >= deadlineMs) return;

    const timeUntilDeadline = deadlineMs - now;

    const normalDelay = isShortAnswer ? TEXT_SAVE_DELAY_MS : 0;

    const delay = Math.min(
      normalDelay,
      Math.max(0, timeUntilDeadline - DEADLINE_SAVE_BUFFER_MS),
    );

    const timer = window.setTimeout(() => {
      void flushDraft();
    }, delay);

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

  // Save when the student switches tabs or leaves the page.
  useEffect(() => {
    const flushOnHide = () => {
      if (document.visibilityState === "hidden") {
        void flushDraft();
      }
    };

    document.addEventListener("visibilitychange", flushOnHide);
    window.addEventListener("pagehide", flushOnHide);

    return () => {
      document.removeEventListener("visibilitychange", flushOnHide);
      window.removeEventListener("pagehide", flushOnHide);
    };
  }, [flushDraft]);

  // ---------------------------------------------------------
  // Answer input handlers
  // ---------------------------------------------------------

  const updateSelectedOptions = useCallback(
    (optionId: string, checked: boolean, multiple: boolean) => {
      const previous = latestRef.current.selectedIds;

      let next: string[];

      if (multiple) {
        next = checked
          ? [...new Set([...previous, optionId])]
          : previous.filter((id) => id !== optionId);
      } else {
        next = [optionId];
      }

      // Update the ref before React schedules a render.
      latestRef.current = {
        ...latestRef.current,
        selectedIds: next,
      };

      setSelectedIds(next);

      // Start saving the selection immediately.
      void flushDraft();
    },
    [flushDraft],
  );

  const updateAnswerText = useCallback((value: string) => {
    // Update the ref synchronously.
    latestRef.current = {
      ...latestRef.current,
      answerText: value,
    };

    setAnswerText(value);
  }, []);

  // ---------------------------------------------------------
  // Submission
  // ---------------------------------------------------------

  const submit = useCallback(
    async (automatic: boolean) => {
      if (submittingRef.current || completed) return;

      submittingRef.current = true;
      setSubmitting(true);
      setError("");

      try {
        // Manual submissions happen before the deadline.
        // Make sure the latest draft save has finished first.
        if (!automatic) {
          await flushDraft();
        } else {
          // At timeout, wait only for a draft request that was
          // already in progress. Do not start a new late draft.
          const pendingDraft = saveStateRef.current.promise;

          if (pendingDraft) {
            await pendingDraft;
          }
        }

        // Read the latest answer after waiting for pending saves.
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

        const response = await fetch(
          `/api/quizzes/attempt/${sessionId}/answer`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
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
                ? "Time ran out on the previous question and no answer was saved before the deadline, so it was recorded as unanswered."
                : payload.autoSubmitted
                  ? "Time ran out on the previous question. Your saved answer was submitted automatically."
                  : "",
            );

            // Prepare the next question before updating React state.
            const nextQuestion = payload.next as RunnerQuestion;

            latestRef.current = {
              current: nextQuestion,
              selectedIds: [],
              answerText: "",
            };

            savedDraftRef.current = "";
            saveStateRef.current.dirty = false;

            setSelectedIds([]);
            setAnswerText("");
            setVideoStatus("empty");

            // Reset the countdown immediately for the next question.
            setRemainingSeconds(nextQuestion.durationSeconds);

            setCurrent(nextQuestion);

            return;
          }
        }

        if (response.status === 409 && payload?.code === "ALREADY_HANDLED") {
          // The server already recorded this question.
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

        if (automatic) {
          window.setTimeout(
            () => setRetryTick((tick) => tick + 1),
            RETRY_DELAY_MS,
          );
        }
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
    },
    [router, sessionId, flushDraft, completed],
  );

  // ---------------------------------------------------------
  // Automatic timeout submission
  // ---------------------------------------------------------

  useEffect(() => {
    if (completed) return;

    // Do not submit a new question using the previous
    // question's expired countdown.
    if (getServerNow() < deadlineMs) return;

    if (remainingSeconds > 0) return;

    const stillFinishingVideo =
      isVideo &&
      (videoStatus === "recording" || videoStatus === "uploading") &&
      getServerNow() <= deadlineMs + VIDEO_UPLOAD_GRACE_SECONDS * 1000;

    if (stillFinishingVideo) return;

    const timer = window.setTimeout(() => {
      void submit(true);
    }, 0);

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

  // ---------------------------------------------------------
  // Display state
  // ---------------------------------------------------------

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

      <div className="mb-5 flex justify-end">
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
          className="h-full rounded-full bg-[#e4c45c] transition-[width] shadow-[0_0_12px_rgba(228,196,92,0.35)]"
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

      <div className="rounded-3xl border border-white/15 bg-white/[0.08] p-4 shadow-2xl backdrop-blur sm:p-7">
        <div className="rounded-2xl bg-white p-6 text-[#17213d] shadow-sm sm:p-9">
          <p className="mb-3 text-xs font-extrabold uppercase tracking-[0.16em] text-[#006b3f]">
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
                width: `${Math.min(
                  100,
                  (remainingSeconds / current.durationSeconds) * 100,
                )}%`,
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
                    onChange={(event) => updateAnswerText(event.target.value)}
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
                      } ${
                        selected
                          ? "ring-4 ring-white ring-offset-2 ring-offset-[#00381f]"
                          : ""
                      } ${locked ? "cursor-default opacity-70" : ""}`}
                    >
                      <input
                        type={multiple ? "checkbox" : "radio"}
                        name={`answer-${current.questionIndex}`}
                        checked={selected}
                        onChange={(event) =>
                          updateSelectedOptions(
                            option.id,
                            event.target.checked,
                            multiple,
                          )
                        }
                        className="sr-only"
                      />

                      <span
                        aria-hidden="true"
                        className={`flex size-10 shrink-0 items-center justify-center rounded-xl text-sm font-black ${selected ? "bg-[#006b3f] text-white" : "bg-slate-100 text-slate-600"}`}
                      >
                        {String.fromCharCode(65 + index)}
                      </span>

                      <span className="text-base font-semibold leading-6 sm:text-lg">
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
              Time is up. Submitting your saved answer…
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
            className="w-full rounded-xl bg-[#e4c45c] px-5 py-4 text-base font-extrabold text-[#073b29] shadow-lg transition hover:bg-[#f0d778] disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:min-w-52"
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
