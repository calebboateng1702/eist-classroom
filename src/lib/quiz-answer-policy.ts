import { z } from "zod";

/**
 * Timeout policy for quiz questions. The server is authoritative: the browser
 * timer only triggers submission, and every decision below is made from
 * server-side timestamps.
 *
 * | Student's situation at the deadline | Behaviour                               |
 * | ----------------------------------- | --------------------------------------- |
 * | Selected option(s), not submitted   | Auto-submit the saved selection         |
 * | Typed text, not submitted           | Auto-submit the saved text              |
 * | Nothing selected                    | Empty response, recorded as timed out   |
 * | Video confirmed (started in time)   | Accept the video answer                 |
 * | Video upload still in flight        | Wait up to the upload grace window      |
 * | Video not uploaded / grace elapsed  | Empty response, recorded as timed out   |
 * | Already submitted                   | Never submitted a second time           |
 */

/** How long an upload that STARTED before the deadline may take to finish. */
export const VIDEO_UPLOAD_GRACE_SECONDS = 90;

/** The recorder stops this long before the deadline so the upload can start. */
export const VIDEO_STOP_MARGIN_SECONDS = 4;

/** The shortest remaining time in which a recording may still be started. */
export const VIDEO_MIN_RECORDING_SECONDS = 8;

export const MAX_DRAFT_OPTIONS = 20;
export const MAX_DRAFT_TEXT_LENGTH = 5000;

export const draftSchema = z.object({
  optionIds: z.array(z.string().uuid()).max(MAX_DRAFT_OPTIONS),
  answerText: z.string().max(MAX_DRAFT_TEXT_LENGTH),
});

export type QuizDraft = z.infer<typeof draftSchema>;

export function readDraft(value: unknown): QuizDraft | null {
  const parsed = draftSchema.safeParse(value);
  if (!parsed.success) return null;
  return {
    optionIds: [...new Set(parsed.data.optionIds)],
    answerText: parsed.data.answerText,
  };
}

export type ExpiredResponse =
  | { kind: "draft"; optionIds: string[]; answerText: string }
  | { kind: "empty" };

/**
 * Decides what to record for a non-video question whose deadline has passed.
 * Only the saved draft counts: whatever the browser sends after the deadline is
 * ignored, so a late request cannot change the answer.
 */
export function resolveExpiredResponse(input: {
  questionType: string;
  draft: QuizDraft | null;
  validOptionIds: ReadonlySet<string>;
}): ExpiredResponse {
  const { draft, questionType } = input;
  if (!draft) return { kind: "empty" };

  if (questionType === "SHORT_ANSWER") {
    const answerText = draft.answerText.trim();
    return answerText
      ? { kind: "draft", optionIds: [], answerText }
      : { kind: "empty" };
  }

  if (questionType === "VIDEO_ANSWER") return { kind: "empty" };

  const optionIds = draft.optionIds;
  if (!optionIds.length || optionIds.some((id) => !input.validOptionIds.has(id))) {
    return { kind: "empty" };
  }
  if (questionType !== "MULTIPLE_SELECT" && optionIds.length !== 1) {
    return { kind: "empty" };
  }
  return { kind: "draft", optionIds, answerText: "" };
}

export type VideoDeadlineDecision = "finalize" | "wait" | "timeout";

/** What to do with a VIDEO_ANSWER question whose deadline has passed. */
export function decideVideoAtDeadline(input: {
  now: Date;
  deadlineAt: Date;
  uploadStartedAt: Date | null;
  uploadedAt: Date | null;
  graceSeconds?: number;
}): VideoDeadlineDecision {
  const graceMs = (input.graceSeconds ?? VIDEO_UPLOAD_GRACE_SECONDS) * 1000;
  const startedInTime =
    input.uploadStartedAt !== null && input.uploadStartedAt < input.deadlineAt;
  if (!startedInTime) return "timeout";

  const graceEndsAt = input.deadlineAt.getTime() + graceMs;
  if (input.uploadedAt && input.uploadedAt.getTime() <= graceEndsAt) {
    return "finalize";
  }
  return input.now.getTime() <= graceEndsAt ? "wait" : "timeout";
}

/** Latest moment a video upload for this question may still be confirmed. */
export function videoUploadCutoff(deadlineAt: Date, graceSeconds = VIDEO_UPLOAD_GRACE_SECONDS) {
  return new Date(deadlineAt.getTime() + graceSeconds * 1000);
}
