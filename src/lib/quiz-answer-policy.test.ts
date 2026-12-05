import assert from "node:assert/strict";
import test from "node:test";
import {
  decideVideoAtDeadline,
  readDraft,
  resolveExpiredResponse,
  videoUploadCutoff,
} from "./quiz-answer-policy";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const valid = new Set([A, B]);
const deadline = new Date("2026-12-05T10:00:00Z");
const at = (seconds: number) => new Date(deadline.getTime() + seconds * 1000);

test("a saved single selection is auto-submitted at the deadline", () => {
  const result = resolveExpiredResponse({
    questionType: "MULTIPLE_CHOICE",
    draft: { optionIds: [A], answerText: "" },
    validOptionIds: valid,
  });
  assert.deepEqual(result, { kind: "draft", optionIds: [A], answerText: "" });
});

test("multiple selections are preserved for multiple-select questions", () => {
  const result = resolveExpiredResponse({
    questionType: "MULTIPLE_SELECT",
    draft: { optionIds: [A, B], answerText: "" },
    validOptionIds: valid,
  });
  assert.deepEqual(result, { kind: "draft", optionIds: [A, B], answerText: "" });
});

test("two selections on a single-answer question are not trusted", () => {
  const result = resolveExpiredResponse({
    questionType: "TRUE_FALSE",
    draft: { optionIds: [A, B], answerText: "" },
    validOptionIds: valid,
  });
  assert.equal(result.kind, "empty");
});

test("options from another question are rejected", () => {
  const result = resolveExpiredResponse({
    questionType: "MULTIPLE_CHOICE",
    draft: { optionIds: ["33333333-3333-4333-8333-333333333333"], answerText: "" },
    validOptionIds: valid,
  });
  assert.equal(result.kind, "empty");
});

test("no draft means an empty, timed-out response", () => {
  assert.equal(
    resolveExpiredResponse({ questionType: "MULTIPLE_CHOICE", draft: null, validOptionIds: valid }).kind,
    "empty",
  );
});

test("typed text is preserved and blank text is not", () => {
  assert.deepEqual(
    resolveExpiredResponse({
      questionType: "SHORT_ANSWER",
      draft: { optionIds: [], answerText: "  my answer " },
      validOptionIds: valid,
    }),
    { kind: "draft", optionIds: [], answerText: "my answer" },
  );
  assert.equal(
    resolveExpiredResponse({
      questionType: "SHORT_ANSWER",
      draft: { optionIds: [], answerText: "   " },
      validOptionIds: valid,
    }).kind,
    "empty",
  );
});

test("drafts are validated and de-duplicated", () => {
  assert.equal(readDraft({ optionIds: ["x"], answerText: "" }), null);
  assert.deepEqual(readDraft({ optionIds: [A, A], answerText: "" }), {
    optionIds: [A],
    answerText: "",
  });
});

test("video: no upload started before the deadline times out", () => {
  assert.equal(
    decideVideoAtDeadline({ now: at(1), deadlineAt: deadline, uploadStartedAt: null, uploadedAt: null }),
    "timeout",
  );
  assert.equal(
    decideVideoAtDeadline({ now: at(1), deadlineAt: deadline, uploadStartedAt: at(0.5), uploadedAt: at(0.8) }),
    "timeout",
  );
});

test("video: an upload started in time may finish within the grace window", () => {
  const started = at(-3);
  assert.equal(
    decideVideoAtDeadline({ now: at(20), deadlineAt: deadline, uploadStartedAt: started, uploadedAt: null }),
    "wait",
  );
  assert.equal(
    decideVideoAtDeadline({ now: at(25), deadlineAt: deadline, uploadStartedAt: started, uploadedAt: at(24) }),
    "finalize",
  );
});

test("video: the grace window is bounded", () => {
  const started = at(-3);
  assert.equal(
    decideVideoAtDeadline({ now: at(91), deadlineAt: deadline, uploadStartedAt: started, uploadedAt: null }),
    "timeout",
  );
  assert.equal(
    decideVideoAtDeadline({ now: at(95), deadlineAt: deadline, uploadStartedAt: started, uploadedAt: at(92) }),
    "timeout",
  );
  assert.equal(videoUploadCutoff(deadline).getTime(), at(90).getTime());
});
