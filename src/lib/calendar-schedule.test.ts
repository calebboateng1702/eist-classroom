import assert from "node:assert/strict";
import test from "node:test";
import { expandWeeklySchedule } from "@/lib/calendar-schedule";

const wednesdaySchedule = {
  dayOfWeek: 3,
  startMinute: 9 * 60 + 30,
  endMinute: 11 * 60,
  semesterStartsAt: new Date("2026-11-01T00:00:00.000Z"),
  semesterEndsAt: new Date("2026-12-01T00:00:00.000Z"),
};

test("expands weekly meetings on the selected weekday", () => {
  const occurrences = expandWeeklySchedule(
    wednesdaySchedule,
    new Date("2026-11-23T00:00:00.000Z"),
    new Date("2026-11-30T00:00:00.000Z"),
  );

  assert.deepEqual(
    occurrences.map(({ dateId }) => dateId),
    ["2026-11-25"],
  );
  assert.equal(occurrences[0].startsAt.toISOString(), "2026-11-25T09:30:00.000Z");
  assert.equal(occurrences[0].endsAt.toISOString(), "2026-11-25T11:00:00.000Z");
});

test("clips occurrences to the semester and requested date range", () => {
  const occurrences = expandWeeklySchedule(
    {
      ...wednesdaySchedule,
      semesterStartsAt: new Date("2026-11-26T00:00:00.000Z"),
      semesterEndsAt: new Date("2026-12-15T00:00:00.000Z"),
    },
    new Date("2026-11-25T00:00:00.000Z"),
    new Date("2026-12-10T00:00:00.000Z"),
  );

  assert.deepEqual(
    occurrences.map(({ dateId }) => dateId),
    ["2026-12-02", "2026-12-09"],
  );
});

test("excludes meetings at the exclusive semester end boundary", () => {
  const occurrences = expandWeeklySchedule(
    {
      ...wednesdaySchedule,
      semesterEndsAt: new Date("2026-11-25T00:00:00.000Z"),
    },
    new Date("2026-11-23T00:00:00.000Z"),
    new Date("2026-11-30T00:00:00.000Z"),
  );

  assert.equal(occurrences.length, 0);
});

test("excludes occurrences outside the requested time range", () => {
  const occurrences = expandWeeklySchedule(
    wednesdaySchedule,
    new Date("2026-11-25T10:00:00.000Z"),
    new Date("2026-11-26T00:00:00.000Z"),
  );

  assert.equal(occurrences.length, 0);
});

test("supports a meeting that starts exactly at the range boundary", () => {
  const occurrences = expandWeeklySchedule(
    wednesdaySchedule,
    new Date("2026-11-25T09:30:00.000Z"),
    new Date("2026-11-26T00:00:00.000Z"),
  );

  assert.equal(occurrences.length, 1);
  assert.equal(occurrences[0].dateId, "2026-11-25");
});
