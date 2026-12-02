import assert from "node:assert/strict";
import test from "node:test";
import { getPresentationParticipantError } from "./presentation-participants";

const enrolled = new Set(["student-a", "student-b", "student-c"]);
const noConflicts = new Set<string>();

test("individual entries require exactly one actively enrolled student", () => {
  assert.equal(
    getPresentationParticipantError({
      mode: "INDIVIDUAL",
      selectedStudentIds: ["student-a"],
      activeEnrolledStudentIds: enrolled,
      assignedToOtherEntries: noConflicts,
    }),
    null,
  );
  assert.match(
    getPresentationParticipantError({
      mode: "INDIVIDUAL",
      selectedStudentIds: ["student-a", "student-b"],
      activeEnrolledStudentIds: enrolled,
      assignedToOtherEntries: noConflicts,
    }) ?? "",
    /exactly one/,
  );
});

test("group entries require at least two participants", () => {
  assert.equal(
    getPresentationParticipantError({
      mode: "GROUP",
      selectedStudentIds: ["student-a", "student-b"],
      activeEnrolledStudentIds: enrolled,
      assignedToOtherEntries: noConflicts,
    }),
    null,
  );
  assert.match(
    getPresentationParticipantError({
      mode: "GROUP",
      selectedStudentIds: ["student-a"],
      activeEnrolledStudentIds: enrolled,
      assignedToOtherEntries: noConflicts,
    }) ?? "",
    /at least two/,
  );
});

test("rejects unenrolled students and students already assigned elsewhere", () => {
  assert.match(
    getPresentationParticipantError({
      mode: "INDIVIDUAL",
      selectedStudentIds: ["student-not-enrolled"],
      activeEnrolledStudentIds: enrolled,
      assignedToOtherEntries: noConflicts,
    }) ?? "",
    /actively enrolled/,
  );
  assert.match(
    getPresentationParticipantError({
      mode: "INDIVIDUAL",
      selectedStudentIds: ["student-a"],
      activeEnrolledStudentIds: enrolled,
      assignedToOtherEntries: new Set(["student-a"]),
    }) ?? "",
    /more than one entry/,
  );
});

test("rejects duplicate student IDs in the submitted assignment", () => {
  assert.match(
    getPresentationParticipantError({
      mode: "GROUP",
      selectedStudentIds: ["student-a", "student-a"],
      activeEnrolledStudentIds: enrolled,
      assignedToOtherEntries: noConflicts,
    }) ?? "",
    /more than once/,
  );
});
