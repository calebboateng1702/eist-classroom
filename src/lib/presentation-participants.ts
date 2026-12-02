export function getPresentationParticipantError(input: {
  mode: "INDIVIDUAL" | "GROUP";
  selectedStudentIds: readonly string[];
  activeEnrolledStudentIds: ReadonlySet<string>;
  assignedToOtherEntries: ReadonlySet<string>;
}) {
  if (new Set(input.selectedStudentIds).size !== input.selectedStudentIds.length) {
    return "A student cannot be selected more than once.";
  }
  if (input.mode === "INDIVIDUAL" && input.selectedStudentIds.length !== 1) {
    return "An individual presentation entry must have exactly one student.";
  }
  if (input.mode === "GROUP" && input.selectedStudentIds.length < 2) {
    return "A group presentation entry must have at least two students.";
  }
  if (
    input.selectedStudentIds.some(
      (studentId) => !input.activeEnrolledStudentIds.has(studentId),
    )
  ) {
    return "Every participant must be actively enrolled in this course offering.";
  }
  if (
    input.selectedStudentIds.some((studentId) =>
      input.assignedToOtherEntries.has(studentId),
    )
  ) {
    return "A student cannot be assigned to more than one entry in this assessment.";
  }
  return null;
}
