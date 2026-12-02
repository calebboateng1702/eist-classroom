export type CourseForumAccessInput = {
  roles: readonly string[];
  permissions: readonly string[];
  isEnrolled: boolean;
  isAssignedStaff: boolean;
};

export function getCourseForumPermissions({
  roles,
  permissions,
  isEnrolled,
  isAssignedStaff,
}: CourseForumAccessInput) {
  const canManageAll = permissions.includes("courses.manage");
  const canModerate =
    canManageAll ||
    (permissions.includes("courses.view.assigned") && isAssignedStaff);
  const canParticipate =
    canManageAll ||
    canModerate ||
    (roles.includes("STUDENT") &&
      permissions.includes("courses.view.enrolled") &&
      isEnrolled);

  return {
    canAccess: canParticipate,
    canModerate,
  };
}
