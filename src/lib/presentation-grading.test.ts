import assert from "node:assert/strict";
import test from "node:test";
import { getPresentationGradeError } from "./presentation-grading";

const criteria = [
  { id: "content", weight: 60 },
  { id: "delivery", weight: 40 },
];

test("calculates the total from criterion scores within weighted limits", () => {
  assert.deepEqual(
    getPresentationGradeError({
      criteria,
      scores: [
        { criterionId: "content", scoreHundredths: 5250 },
        { criterionId: "delivery", scoreHundredths: 3500 },
      ],
    }),
    { valid: true, error: null, totalScore: 87.5 },
  );
});

test("requires every rubric criterion exactly once", () => {
  assert.match(
    getPresentationGradeError({
      criteria,
      scores: [{ criterionId: "content", scoreHundredths: 5000 }],
    }).error ?? "",
    /every rubric criterion exactly once/,
  );
  assert.match(
    getPresentationGradeError({
      criteria,
      scores: [
        { criterionId: "content", scoreHundredths: 5000 },
        { criterionId: "content", scoreHundredths: 1000 },
      ],
    }).error ?? "",
    /every rubric criterion exactly once/,
  );
});

test("rejects unknown criteria, fractional units, and scores above criterion weight", () => {
  for (const invalidScore of [
    { criterionId: "content", scoreHundredths: 6001 },
    { criterionId: "delivery", scoreHundredths: 4001 },
    { criterionId: "missing", scoreHundredths: 100 },
    { criterionId: "content", scoreHundredths: 100.5 },
  ]) {
    const scores =
      invalidScore.criterionId === "content"
        ? [invalidScore, { criterionId: "delivery", scoreHundredths: 0 }]
        : [
            { criterionId: "content", scoreHundredths: 0 },
            invalidScore,
          ];
    assert.match(
      getPresentationGradeError({ criteria, scores }).error ?? "",
      /between 0 and its rubric weight/,
    );
  }
});
