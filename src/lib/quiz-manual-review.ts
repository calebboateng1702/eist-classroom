export type QuizReviewAttempt = {
  response: unknown;
  questionType: string;
  timedOut: boolean;
  gradedAt: Date | null;
};

export function hasQuizResponse(response: unknown) {
  return (
    (Array.isArray(response) && response.length > 0) ||
    (typeof response === "string" && Boolean(response.trim())) ||
    (typeof response === "object" &&
      response !== null &&
      "kind" in response &&
      response.kind === "video")
  );
}

export function isPendingManualReview(attempt: QuizReviewAttempt) {
  return (
    ["SHORT_ANSWER", "VIDEO_ANSWER"].includes(attempt.questionType) &&
    hasQuizResponse(attempt.response) &&
    !attempt.timedOut &&
    !attempt.gradedAt
  );
}

export function countPendingManualReviews(attempts: QuizReviewAttempt[]) {
  return attempts.filter(isPendingManualReview).length;
}
