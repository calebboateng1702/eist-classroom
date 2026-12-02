import assert from "node:assert/strict";
import test from "node:test";
import {
  AI_ANALYTICS_MIN_SAMPLE_SIZE,
  isSafeAggregateSample,
  redactQuestionExcerpt,
} from "./ai-analytics-data";

test("AI analytics suppresses aggregate samples below ten", () => {
  assert.equal(isSafeAggregateSample(AI_ANALYTICS_MIN_SAMPLE_SIZE - 1), false);
  assert.equal(isSafeAggregateSample(AI_ANALYTICS_MIN_SAMPLE_SIZE), true);
  assert.equal(isSafeAggregateSample(12.5), false);
});

test("quiz excerpt redaction removes contact details and bounds text", () => {
  const excerpt = redactQuestionExcerpt(
    "Explain this topic. Student Kwame Mensah. Contact learner@example.com or +233 24 123 4567. STUDENT123",
  );

  assert.equal(excerpt.includes("learner@example.com"), false);
  assert.equal(excerpt.includes("+233 24 123 4567"), false);
  assert.equal(excerpt.includes("STUDENT123"), false);
  assert.equal(excerpt.includes("Kwame"), false);
  assert.ok(excerpt.length <= 220);
});
