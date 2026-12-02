export function isQuizDeadlineExpired(deadlineAt: Date, now: Date) {
  return now >= deadlineAt;
}

export function getNextQuestionDeadline(
  currentDeadline: Date,
  nextQuestionTimeLimitSeconds: number,
  timedOut: boolean,
  submittedAt: Date,
) {
  const startsAt = timedOut ? currentDeadline : submittedAt;
  return {
    startedAt: startsAt,
    deadlineAt: new Date(startsAt.getTime() + nextQuestionTimeLimitSeconds * 1000),
  };
}
