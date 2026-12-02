export function getPresentationScheduleError(input: {
  scheduledAt?: Date | null;
  submissionDueAt?: Date | null;
}) {
  return input.scheduledAt &&
    input.submissionDueAt &&
    input.submissionDueAt > input.scheduledAt
    ? "The submission deadline must be at or before the presentation date."
    : null;
}

export function isPresentationSubmissionOpen(
  submissionDueAt: Date | null,
  now: Date,
) {
  return submissionDueAt === null || submissionDueAt > now;
}
