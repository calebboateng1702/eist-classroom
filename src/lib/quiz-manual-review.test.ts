import assert from "node:assert/strict";
import test from "node:test";
import {
  countPendingManualReviews,
  hasQuizResponse,
  isPendingManualReview,
} from "./quiz-manual-review";

test("manual review counts only answered, submitted theory responses not yet graded", () => {
  const attempts = [
    { response: "A considered answer", questionType: "SHORT_ANSWER", timedOut: false, gradedAt: null },
    { response: "   ", questionType: "SHORT_ANSWER", timedOut: false, gradedAt: null },
    { response: "Submitted late", questionType: "SHORT_ANSWER", timedOut: true, gradedAt: null },
    { response: "Already reviewed", questionType: "SHORT_ANSWER", timedOut: false, gradedAt: new Date() },
    { response: ["option-id"], questionType: "MULTIPLE_CHOICE", timedOut: false, gradedAt: null },
  ];

  assert.equal(countPendingManualReviews(attempts), 1);
  assert.equal(isPendingManualReview(attempts[0]), true);
  assert.equal(isPendingManualReview(attempts[1]), false);
});

test("quiz response detection handles choice arrays and non-empty text", () => {
  assert.equal(hasQuizResponse(["option-id"]), true);
  assert.equal(hasQuizResponse([]), false);
  assert.equal(hasQuizResponse("  theory answer  "), true);
  assert.equal(hasQuizResponse(" \n "), false);
  assert.equal(hasQuizResponse(null), false);
});
