import assert from "node:assert/strict";
import test from "node:test";
import { parseQuizQuestionsFromText } from "./quiz-pdf-import";

test("extracts numbered multiple-choice questions and inline correct markers", () => {
  const result = parseQuizQuestionsFromText(
    [
      "1. Which city is the capital of Ghana?",
      "A. Kumasi",
      "B. Accra *",
      "C. Tamale",
      "D. Ho",
      "2) Select the prime numbers",
      "A) 4",
      "B) 5 ✓",
      "*C: 7 [correct]",
    ].join("\n"),
  );

  assert.equal(result.questions.length, 2);
  assert.equal(result.questions[0].prompt, "Which city is the capital of Ghana?");
  assert.equal(result.questions[0].options[1].isCorrect, true);
  assert.equal(result.questions[1].type, "MULTIPLE_SELECT");
  assert.deepEqual(
    result.questions[1].options.map(({ isCorrect }) => isCorrect),
    [false, true, true],
  );
  assert.equal(result.unansweredQuestionCount, 0);
});

test("supports multi-line prompts, true/false questions, and unmarked answers", () => {
  const result = parseQuizQuestionsFromText(
    [
      "Question 1: The Earth revolves",
      "around which object?",
      "A. The Moon",
      "B. The Sun",
      "Question 2: Water is wet",
      "A. True",
      "B. False",
    ].join("\n"),
  );

  assert.equal(result.questions.length, 2);
  assert.equal(result.questions[0].prompt, "The Earth revolves around which object?");
  assert.equal(result.questions[1].type, "TRUE_FALSE");
  assert.equal(result.unansweredQuestionCount, 2);
});

test("skips malformed questions and removes answer marker text", () => {
  const result = parseQuizQuestionsFromText(
    [
      "1. Valid question",
      "A. Wrong",
      "B. Right (correct)",
      "2. Missing options",
      "A. Only one",
    ].join("\n"),
  );

  assert.equal(result.questions.length, 1);
  assert.equal(result.questions[0].options[1].text, "Right");
  assert.equal(result.questions[0].options[1].isCorrect, true);
  assert.equal(result.skippedQuestionCount, 1);
});
