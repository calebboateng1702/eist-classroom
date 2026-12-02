export type QuizReviewAttempt = {
  response: unknown;
  questionType: string;
  timedOut: boolean;
  gradedAt: Date | null;
};

export function hasQuizResponse(response: unknown) {
  return (
    (Array.isArray(response) && response.length > 0) ||
    (typeof response === "string" && Boolean(response.trim()))
  );
}

export function isPendingManualReview(attempt: QuizReviewAttempt) {
  return (
    attempt.questionType === "SHORT_ANSWER" &&
    hasQuizResponse(attempt.response) &&
    !attempt.timedOut &&
    !attempt.gradedAt
  );
}

export function countPendingManualReviews(attempts: QuizReviewAttempt[]) {
  return attempts.filter(isPendingManualReview).length;
}
