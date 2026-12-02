import assert from "node:assert/strict";
import test from "node:test";
import {
  getNextQuestionDeadline,
  isQuizDeadlineExpired,
} from "./quiz-deadline";

test("the server deadline is expired at the exact deadline", () => {
  const deadline = new Date("2026-11-29T12:00:00.000Z");
  assert.equal(isQuizDeadlineExpired(deadline, new Date(deadline.getTime() - 1)), false);
  assert.equal(isQuizDeadlineExpired(deadline, deadline), true);
  assert.equal(isQuizDeadlineExpired(deadline, new Date(deadline.getTime() + 1)), true);
});

test("timing out anchors the next question to the previous server deadline", () => {
  const previousDeadline = new Date("2026-11-29T12:00:00.000Z");
  const returnedMuchLater = new Date("2026-11-29T14:00:00.000Z");
  const next = getNextQuestionDeadline(previousDeadline, 30, true, returnedMuchLater);

  assert.equal(next.startedAt.getTime(), previousDeadline.getTime());
  assert.equal(next.deadlineAt.getTime(), previousDeadline.getTime() + 30_000);
  assert.equal(isQuizDeadlineExpired(next.deadlineAt, returnedMuchLater), true);
});

test("an answered question starts the next question when the server accepts the answer", () => {
  const previousDeadline = new Date("2026-11-29T12:00:00.000Z");
  const submittedAt = new Date(previousDeadline.getTime() - 5_000);
  const next = getNextQuestionDeadline(previousDeadline, 45, false, submittedAt);

  assert.equal(next.startedAt.getTime(), submittedAt.getTime());
  assert.equal(next.deadlineAt.getTime(), submittedAt.getTime() + 45_000);
});
