export function canManageCourseFeedback(
  permissions: readonly string[],
  isAssignedToOffering: boolean,
) {
  return (
    permissions.includes("feedback.manage") ||
    (permissions.includes("feedback.manage.assigned") && isAssignedToOffering)
  );
}

export function canViewCourseFeedback(
  input: {
    actorId: string;
    permissions: readonly string[];
    isAssignedToOffering: boolean;
    recipientUserId: string | null;
  },
) {
  if (input.permissions.includes("feedback.manage")) return true;
  return (
    input.permissions.includes("feedback.view.assigned") &&
    input.isAssignedToOffering &&
    (input.recipientUserId === null || input.recipientUserId === input.actorId)
  );
}
