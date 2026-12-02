import assert from "node:assert/strict";
import test from "node:test";
import { getPresentationResultsPublicationError } from "./presentation-grading";

const criteria = [
  { id: "content", weight: 60 },
  { id: "delivery", weight: 40 },
];

test("allows result publication when every entry has complete matching rubric scores", () => {
  assert.equal(
    getPresentationResultsPublicationError({
      criteria,
      entries: [
        {
          title: "Individual 1",
          grade: {
            score: 85,
            criterionScores: [
              { criterionId: "content", score: 50 },
              { criterionId: "delivery", score: 35 },
            ],
          },
        },
      ],
    }),
    null,
  );
});

test("requires entries, a valid rubric, and a grade for every entry", () => {
  assert.match(
    getPresentationResultsPublicationError({ criteria, entries: [] }) ?? "",
    /at least one entry/,
  );
  assert.match(
    getPresentationResultsPublicationError({
      criteria: [],
      entries: [{ title: "Entry", grade: null }],
    }) ?? "",
    /rubric is invalid/,
  );
  assert.match(
    getPresentationResultsPublicationError({
      criteria,
      entries: [{ title: "Entry 1", grade: null }],
    }) ?? "",
    /Grade every presentation entry/,
  );
});

test("rejects incomplete rubric scores and totals that differ from criterion scores", () => {
  assert.match(
    getPresentationResultsPublicationError({
      criteria,
      entries: [
        {
          title: "Entry 1",
          grade: {
            score: 80,
            criterionScores: [{ criterionId: "content", score: 50 }],
          },
        },
      ],
    }) ?? "",
    /saved scores/,
  );
  assert.match(
    getPresentationResultsPublicationError({
      criteria,
      entries: [
        {
          title: "Entry 1",
          grade: {
            score: 86,
            criterionScores: [
              { criterionId: "content", score: 50 },
              { criterionId: "delivery", score: 35 },
            ],
          },
        },
      ],
    }) ?? "",
    /does not match/,
  );
});
