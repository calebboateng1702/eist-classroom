export function canManagePresentationOffering(
  permissions: readonly string[],
  isAssignedStaff: boolean,
) {
  return (
    permissions.includes("presentations.manage") ||
    (permissions.includes("presentations.manage.assigned") && isAssignedStaff)
  );
}
