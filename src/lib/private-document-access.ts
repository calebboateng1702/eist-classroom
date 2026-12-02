export function canDownloadAssignmentSubmission(input: {
  userId: string;
  permissions: readonly string[];
  submissionUserId: string;
  isEnrolledInOffering: boolean;
  assignedStaffUserIds: readonly string[];
}) {
  return (
    input.permissions.includes("assignments.manage") ||
    (input.permissions.includes("assignments.manage.assigned") &&
      input.assignedStaffUserIds.includes(input.userId)) ||
    (input.permissions.includes("assignments.submit.own") &&
      input.submissionUserId === input.userId &&
      input.isEnrolledInOffering)
  );
}

export function canDownloadPresentationSubmission(input: {
  userId: string;
  permissions: readonly string[];
  isParticipant: boolean;
  isEnrolledInOffering: boolean;
  assignedStaffUserIds: readonly string[];
}) {
  return (
    input.permissions.includes("presentations.manage") ||
    ([
      "presentations.manage.assigned",
      "presentations.view.assigned",
      "presentations.grade.assigned",
    ].some((permission) => input.permissions.includes(permission)) &&
      input.assignedStaffUserIds.includes(input.userId)) ||
    ([
      "presentations.view.enrolled",
      "presentations.submit.own",
    ].some((permission) => input.permissions.includes(permission)) &&
      input.isParticipant &&
      input.isEnrolledInOffering)
  );
}
