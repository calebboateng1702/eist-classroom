import assert from "node:assert/strict";
import test from "node:test";
import { getPresentationRubricError } from "./presentation-rubric";

test("accepts positive rubric weights that total exactly 100 percent", () => {
  assert.equal(getPresentationRubricError([5000, 3000, 2000]), null);
  assert.equal(getPresentationRubricError([3333, 3333, 3334]), null);
});

test("rejects empty rubrics, non-positive weights, and weights over 100 percent", () => {
  assert.match(getPresentationRubricError([]) ?? "", /at least one/);
  assert.match(getPresentationRubricError([0, 10000]) ?? "", /greater than 0/);
  assert.match(getPresentationRubricError([10001]) ?? "", /no more than 100/);
  assert.match(getPresentationRubricError([1.5, 9998.5]) ?? "", /greater than 0/);
});

test("rejects rubrics whose weights do not total 100 percent", () => {
  assert.match(getPresentationRubricError([4000, 5000]) ?? "", /exactly 100%/);
  assert.match(getPresentationRubricError([6000, 5000]) ?? "", /exactly 100%/);
});
