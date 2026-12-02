import assert from "node:assert/strict";
import test from "node:test";
import {
  canManageAttendance,
  isDuplicateAttendanceError,
  isQrAttendanceWindowValid,
  isStudentEnrolledForOffering,
  isValidManualAttendanceReason,
} from "./attendance-policy";

const now = new Date("2026-11-29T14:00:00.000Z");
const activeQr = {
  expiresAt: new Date(now.getTime() + 30_000),
  revokedAt: null,
  sessionOpen: true,
  startsAt: new Date(now.getTime() - 60_000),
  endsAt: new Date(now.getTime() + 60_000),
};

test("rejects expired QR tokens and tokens at their expiry boundary", () => {
  assert.equal(
    isQrAttendanceWindowValid(
      { ...activeQr, expiresAt: new Date(now.getTime() - 1) },
      now,
    ),
    false,
  );
  assert.equal(
    isQrAttendanceWindowValid({ ...activeQr, expiresAt: now }, now),
    false,
  );
});

test("rejects a reused QR token after rotation revokes it", () => {
  assert.equal(
    isQrAttendanceWindowValid(
      { ...activeQr, revokedAt: new Date(now.getTime() - 1) },
      now,
    ),
    false,
  );
});

test("allows a live shared QR for a new student but blocks duplicate check-in errors", () => {
  assert.equal(isQrAttendanceWindowValid(activeQr, now), true);
  assert.equal(isDuplicateAttendanceError({ code: "P2002" }), true);
  assert.equal(isDuplicateAttendanceError({ code: "P2025" }), false);
});

test("rejects QR check-ins outside the active attendance session window", () => {
  assert.equal(
    isQrAttendanceWindowValid(
      { ...activeQr, sessionOpen: false },
      now,
    ),
    false,
  );
  assert.equal(
    isQrAttendanceWindowValid(
      { ...activeQr, startsAt: new Date(now.getTime() + 1) },
      now,
    ),
    false,
  );
  assert.equal(
    isQrAttendanceWindowValid(
      { ...activeQr, endsAt: now },
      now,
    ),
    false,
  );
});

test("only active enrollment in the session's class and academic year qualifies", () => {
  const offering = { classId: "class-a", academicYearId: "year-a" };

  assert.equal(
    isStudentEnrolledForOffering(
      { classId: "class-a", academicYearId: "year-a", isActive: true },
      offering,
    ),
    true,
  );
  assert.equal(
    isStudentEnrolledForOffering(
      { classId: "class-b", academicYearId: "year-a", isActive: true },
      offering,
    ),
    false,
  );
  assert.equal(
    isStudentEnrolledForOffering(
      { classId: "class-a", academicYearId: "year-b", isActive: true },
      offering,
    ),
    false,
  );
  assert.equal(
    isStudentEnrolledForOffering(
      { classId: "class-a", academicYearId: "year-a", isActive: false },
      offering,
    ),
    false,
  );
  assert.equal(isStudentEnrolledForOffering(null, offering), false);
});

test("limits lecturer attendance actions to assigned offerings unless globally authorized", () => {
  assert.equal(canManageAttendance(["attendance.record"], true), true);
  assert.equal(canManageAttendance(["attendance.record"], false), false);
  assert.equal(canManageAttendance(["attendance.manage"], false), true);
  assert.equal(canManageAttendance(["attendance.view.assigned"], true), false);
});

test("requires a meaningful reason for manual attendance overrides", () => {
  assert.equal(isValidManualAttendanceReason("   "), false);
  assert.equal(isValidManualAttendanceReason("OK"), false);
  assert.equal(isValidManualAttendanceReason("Verified by lecturer"), true);
  assert.equal(isValidManualAttendanceReason("x".repeat(501)), false);
});
