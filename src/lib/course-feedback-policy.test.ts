import assert from "node:assert/strict";
import test from "node:test";
import {
  canManageCourseFeedback,
  canViewCourseFeedback,
} from "@/lib/course-feedback-policy";

test("course feedback management requires global permission or an assigned offering", () => {
  assert.equal(canManageCourseFeedback(["feedback.manage"], false), true);
  assert.equal(canManageCourseFeedback(["feedback.manage.assigned"], true), true);
  assert.equal(canManageCourseFeedback(["feedback.manage.assigned"], false), false);
  assert.equal(canManageCourseFeedback(["feedback.view.assigned"], true), false);
});

test("assigned staff see course feedback and only feedback directly addressed to them", () => {
  const permissions = ["feedback.view.assigned"];
  assert.equal(
    canViewCourseFeedback({
      actorId: "staff-a",
      permissions,
      isAssignedToOffering: true,
      recipientUserId: null,
    }),
    true,
  );
  assert.equal(
    canViewCourseFeedback({
      actorId: "staff-a",
      permissions,
      isAssignedToOffering: true,
      recipientUserId: "staff-a",
    }),
    true,
  );
  assert.equal(
    canViewCourseFeedback({
      actorId: "staff-a",
      permissions,
      isAssignedToOffering: true,
      recipientUserId: "staff-b",
    }),
    false,
  );
  assert.equal(
    canViewCourseFeedback({
      actorId: "staff-a",
      permissions,
      isAssignedToOffering: false,
      recipientUserId: null,
    }),
    false,
  );
});
