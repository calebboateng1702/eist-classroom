import assert from "node:assert/strict";
import test from "node:test";
import {
  canDownloadAssignmentSubmission,
  canDownloadPresentationSubmission,
} from "./private-document-access";

const studentAPermissions = ["assignments.submit.own"];

test("the submission owner can download their file while enrolled", () => {
  assert.equal(
    canDownloadAssignmentSubmission({
      userId: "student-a",
      permissions: studentAPermissions,
      submissionUserId: "student-a",
      isEnrolledInOffering: true,
      assignedStaffUserIds: [],
    }),
    true,
  );
});

test("another student cannot download the owner's file even when enrolled in the same offering", () => {
  assert.equal(
    canDownloadAssignmentSubmission({
      userId: "student-b",
      permissions: studentAPermissions,
      submissionUserId: "student-a",
      isEnrolledInOffering: true,
      assignedStaffUserIds: [],
    }),
    false,
  );
});

test("the owner cannot download after their offering enrollment is inactive", () => {
  assert.equal(
    canDownloadAssignmentSubmission({
      userId: "student-a",
      permissions: studentAPermissions,
      submissionUserId: "student-a",
      isEnrolledInOffering: false,
      assignedStaffUserIds: [],
    }),
    false,
  );
});

test("assigned course staff can download submissions, but unassigned staff cannot", () => {
  const permissions = ["assignments.manage.assigned"];
  const context = {
    userId: "lecturer-a",
    permissions,
    submissionUserId: "student-a",
    isEnrolledInOffering: false,
  };
  assert.equal(
    canDownloadAssignmentSubmission({
      ...context,
      assignedStaffUserIds: ["lecturer-a"],
    }),
    true,
  );
  assert.equal(
    canDownloadAssignmentSubmission({
      ...context,
      assignedStaffUserIds: ["lecturer-b"],
    }),
    false,
  );
});

test("only assigned presentation participants can download while actively enrolled", () => {
  const context = {
    userId: "student-a",
    permissions: ["presentations.submit.own"],
    isEnrolledInOffering: true,
    assignedStaffUserIds: [],
  };
  assert.equal(
    canDownloadPresentationSubmission({ ...context, isParticipant: true }),
    true,
  );
  assert.equal(
    canDownloadPresentationSubmission({ ...context, isParticipant: false }),
    false,
  );
  assert.equal(
    canDownloadPresentationSubmission({
      ...context,
      isParticipant: true,
      isEnrolledInOffering: false,
    }),
    false,
  );
});

test("presentation staff need an assigned offering unless globally authorized", () => {
  const context = {
    userId: "lecturer-a",
    permissions: ["presentations.grade.assigned"],
    isParticipant: false,
    isEnrolledInOffering: false,
  };
  assert.equal(
    canDownloadPresentationSubmission({
      ...context,
      assignedStaffUserIds: ["lecturer-a"],
    }),
    true,
  );
  assert.equal(
    canDownloadPresentationSubmission({
      ...context,
      assignedStaffUserIds: ["lecturer-b"],
    }),
    false,
  );
  assert.equal(
    canDownloadPresentationSubmission({
      ...context,
      permissions: ["presentations.manage"],
      assignedStaffUserIds: [],
    }),
    true,
  );
});
