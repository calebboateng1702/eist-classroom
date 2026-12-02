import assert from "node:assert/strict";
import test from "node:test";
import {
  getPresentationScheduleError,
  isPresentationSubmissionOpen,
} from "@/lib/presentation-schedule";

test("requires a submission deadline to be no later than its scheduled presentation", () => {
  const scheduledAt = new Date("2026-12-10T12:00:00.000Z");
  assert.equal(
    getPresentationScheduleError({
      scheduledAt,
      submissionDueAt: new Date("2026-12-10T12:01:00.000Z"),
    }),
    "The submission deadline must be at or before the presentation date.",
  );
  assert.equal(
    getPresentationScheduleError({
      scheduledAt,
      submissionDueAt: new Date("2026-12-10T12:00:00.000Z"),
    }),
    null,
  );
  assert.equal(
    getPresentationScheduleError({
      scheduledAt: null,
      submissionDueAt: new Date("2026-12-10T12:00:00.000Z"),
    }),
    null,
  );
});

test("locks a submission at its exact deadline", () => {
  const deadline = new Date("2026-12-10T12:00:00.000Z");
  assert.equal(isPresentationSubmissionOpen(deadline, new Date("2026-12-10T11:59:59.999Z")), true);
  assert.equal(isPresentationSubmissionOpen(deadline, deadline), false);
  assert.equal(isPresentationSubmissionOpen(null, deadline), true);
});
