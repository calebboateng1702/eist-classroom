export type QrAttendanceWindow = {
  expiresAt: Date;
  revokedAt: Date | null;
  sessionOpen: boolean;
  startsAt: Date;
  endsAt: Date;
};

export function isQrAttendanceWindowValid(window: QrAttendanceWindow, now: Date) {
  return (
    window.revokedAt === null &&
    window.expiresAt > now &&
    window.sessionOpen &&
    window.startsAt <= now &&
    window.endsAt > now
  );
}

export function isStudentEnrolledForOffering(
  enrollment:
    | {
        classId: string;
        academicYearId: string;
        isActive: boolean;
      }
    | null,
  offering: { classId: string; academicYearId: string },
) {
  return Boolean(
    enrollment?.isActive &&
      enrollment.classId === offering.classId &&
      enrollment.academicYearId === offering.academicYearId,
  );
}

export function canManageAttendance(
  permissions: readonly string[],
  assignedToOffering: boolean,
) {
  return permissions.includes("attendance.manage") ||
    (permissions.includes("attendance.record") && assignedToOffering);
}

export function isValidManualAttendanceReason(reason: string) {
  const trimmed = reason.trim();
  return trimmed.length >= 3 && trimmed.length <= 500;
}

export function isDuplicateAttendanceError(error: { code?: string }) {
  return error.code === "P2002";
}
