export function getPresentationRubricError(weightsInHundredths: readonly number[]) {
  if (weightsInHundredths.length === 0) {
    return "Add at least one rubric criterion.";
  }
  if (
    weightsInHundredths.some(
      (weight) => !Number.isInteger(weight) || weight <= 0 || weight > 10000,
    )
  ) {
    return "Each rubric weight must be greater than 0% and no more than 100%.";
  }
  if (weightsInHundredths.reduce((total, weight) => total + weight, 0) !== 10000) {
    return "Rubric weights must total exactly 100%.";
  }
  return null;
}
