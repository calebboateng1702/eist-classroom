import assert from "node:assert/strict";
import test from "node:test";
import { getCourseForumPermissions } from "@/lib/course-forum-policy";

test("active enrolled students can participate but cannot moderate", () => {
  assert.deepEqual(
    getCourseForumPermissions({
      roles: ["STUDENT"],
      permissions: ["courses.view.enrolled"],
      isEnrolled: true,
      isAssignedStaff: false,
    }),
    { canAccess: true, canModerate: false },
  );
});

test("students without active enrollment cannot access a course forum", () => {
  assert.deepEqual(
    getCourseForumPermissions({
      roles: ["STUDENT"],
      permissions: ["courses.view.enrolled"],
      isEnrolled: false,
      isAssignedStaff: false,
    }),
    { canAccess: false, canModerate: false },
  );
});

test("assigned course staff can participate and moderate only assigned forums", () => {
  assert.deepEqual(
    getCourseForumPermissions({
      roles: ["LECTURER"],
      permissions: ["courses.view.assigned"],
      isEnrolled: false,
      isAssignedStaff: true,
    }),
    { canAccess: true, canModerate: true },
  );
  assert.deepEqual(
    getCourseForumPermissions({
      roles: ["LECTURER"],
      permissions: ["courses.view.assigned"],
      isEnrolled: false,
      isAssignedStaff: false,
    }),
    { canAccess: false, canModerate: false },
  );
});

test("course managers can access and moderate any active course forum", () => {
  assert.deepEqual(
    getCourseForumPermissions({
      roles: ["ADMIN"],
      permissions: ["courses.manage"],
      isEnrolled: false,
      isAssignedStaff: false,
    }),
    { canAccess: true, canModerate: true },
  );
});
