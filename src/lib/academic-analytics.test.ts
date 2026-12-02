import assert from "node:assert/strict";
import test from "node:test";
import {
  averageSummaries,
  classifyStudentPerformance,
  countAttendanceStatuses,
  mergeAttendanceStatusCounts,
  summarizePercentages,
} from "@/lib/academic-analytics";

test("summarizes only available valid percentages and keeps the sample size", () => {
  assert.deepEqual(
    summarizePercentages([80, 90, Number.NaN, 110]),
    { count: 2, average: 85, invalidCount: 2 },
  );
  assert.deepEqual(summarizePercentages([]), {
    count: 0,
    average: null,
    invalidCount: 0,
  });
});

test("combines averages by their recorded sample counts", () => {
  assert.deepEqual(
    averageSummaries([
      { count: 1, average: 80, invalidCount: 0 },
      { count: 3, average: 60, invalidCount: 0 },
      { count: 0, average: null, invalidCount: 1 },
    ]),
    { count: 4, average: 65, invalidCount: 1 },
  );
});

test("attendance summary counts only the statuses that were actually recorded", () => {
  assert.deepEqual(
    countAttendanceStatuses(["PRESENT", "ABSENT", "PRESENT", "EXCUSED"]),
    [
      { status: "ABSENT", count: 1 },
      { status: "EXCUSED", count: 1 },
      { status: "PRESENT", count: 2 },
    ],
  );
});

test("merges recorded attendance counts across courses without inferring statuses", () => {
  assert.deepEqual(
    mergeAttendanceStatusCounts([
      [{ status: "PRESENT", count: 3 }, { status: "EXCUSED", count: 1 }],
      [{ status: "PRESENT", count: 2 }, { status: "ABSENT", count: 1 }],
    ]),
    [
      { status: "ABSENT", count: 1 },
      { status: "EXCUSED", count: 1 },
      { status: "PRESENT", count: 5 },
    ],
  );
});

test("classifies performance at the selected threshold and preserves missing-data state", () => {
  assert.equal(classifyStudentPerformance(49.99, 50), "needs_attention");
  assert.equal(classifyStudentPerformance(50, 50), "on_track");
  assert.equal(classifyStudentPerformance(75, 50), "on_track");
  assert.equal(classifyStudentPerformance(null, 50), "insufficient_data");
});
