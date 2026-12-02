import { getPresentationRubricError } from "./presentation-rubric";

type PresentationGradeValidation =
  | { valid: false; error: string }
  | { valid: true; error: null; totalScore: number };

export function getPresentationGradeError(input: {
  criteria: readonly { id: string; weight: number }[];
  scores: readonly { criterionId: string; scoreHundredths: number }[];
}): PresentationGradeValidation {
  const weightsInHundredths = input.criteria.map(({ weight }) =>
    Math.round(weight * 100),
  );
  const rubricError = getPresentationRubricError(weightsInHundredths);
  if (rubricError) {
    return { valid: false, error: `The rubric is invalid. ${rubricError}` };
  }
  if (
    input.scores.length !== input.criteria.length ||
    new Set(input.scores.map(({ criterionId }) => criterionId)).size !==
      input.scores.length
  ) {
    return {
      valid: false,
      error: "Enter a score for every rubric criterion exactly once.",
    };
  }

  const weightsByCriterionId = new Map(
    input.criteria.map((criterion, index) => [
      criterion.id,
      weightsInHundredths[index],
    ]),
  );
  if (
    input.scores.some(({ criterionId, scoreHundredths }) => {
      const maximum = weightsByCriterionId.get(criterionId);
      return (
        maximum === undefined ||
        !Number.isInteger(scoreHundredths) ||
        scoreHundredths < 0 ||
        scoreHundredths > maximum
      );
    })
  ) {
    return {
      valid: false,
      error: "Each criterion score must be between 0 and its rubric weight.",
    };
  }

  return {
    valid: true,
    error: null,
    totalScore:
      input.scores.reduce((total, { scoreHundredths }) => total + scoreHundredths, 0) /
      100,
  };
}

export function getPresentationResultsPublicationError(input: {
  criteria: readonly { id: string; weight: number }[];
  entries: readonly {
    title: string;
    grade: {
      score: number;
      criterionScores: readonly { criterionId: string; score: number }[];
    } | null;
  }[];
}) {
  if (!input.entries.length) {
    return "Add at least one entry before publishing results.";
  }
  const rubricError = getPresentationRubricError(
    input.criteria.map(({ weight }) => Math.round(weight * 100)),
  );
  if (rubricError) return `The rubric is invalid. ${rubricError}`;

  for (const entry of input.entries) {
    if (!entry.grade) {
      return `Grade every presentation entry before publishing results. "${entry.title}" is not graded.`;
    }

    const scores = entry.grade.criterionScores.map(({ criterionId, score }) => ({
      criterionId,
      scoreHundredths: Math.round(score * 100),
    }));
    if (
      entry.grade.criterionScores.some(
        ({ score }) =>
          !Number.isFinite(score) ||
          Math.abs(score * 100 - Math.round(score * 100)) > 1e-8,
      )
    ) {
      return `The saved scores for "${entry.title}" are invalid.`;
    }

    const validation = getPresentationGradeError({
      criteria: input.criteria,
      scores,
    });
    if (!validation.valid) {
      return `The saved scores for "${entry.title}" are invalid. ${validation.error}`;
    }
    if (
      !Number.isFinite(entry.grade.score) ||
      Math.abs(entry.grade.score * 100 - Math.round(entry.grade.score * 100)) >
        1e-8 ||
      Math.round(entry.grade.score * 100) !==
        Math.round(validation.totalScore * 100)
    ) {
      return `The total for "${entry.title}" does not match its criterion scores.`;
    }
  }

  return null;
}
