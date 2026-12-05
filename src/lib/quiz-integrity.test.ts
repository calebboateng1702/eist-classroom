import assert from "node:assert/strict";
import test from "node:test";
import { integrityEventSchema, summarizeIntegrity } from "./quiz-integrity";

const repeat = (type: string, times: number) => Array(times).fill(type);

test("no signals gives NO_ISSUES", () => {
  const result = summarizeIntegrity({ eventTypes: ["MONITOR_STARTED"], flaggedSnapshots: 0 });
  assert.equal(result.tier, "NO_ISSUES");
  assert.deepEqual(result.reasons, []);
});

test("a few tab switches or exits give SOME_ISSUES", () => {
  const result = summarizeIntegrity({
    eventTypes: [...repeat("TAB_HIDDEN", 2), "FULLSCREEN_EXITED"],
    flaggedSnapshots: 0,
  });
  assert.equal(result.tier, "SOME_ISSUES");
  assert.equal(result.tabSwitches, 2);
});

test("frequent exits give MAJOR_ISSUES", () => {
  const result = summarizeIntegrity({
    eventTypes: repeat("FULLSCREEN_EXITED", 5),
    flaggedSnapshots: 0,
  });
  assert.equal(result.tier, "MAJOR_ISSUES");
});

test("disabled webcam or second monitor is always MAJOR_ISSUES", () => {
  assert.equal(
    summarizeIntegrity({ eventTypes: ["WEBCAM_DISABLED"], flaggedSnapshots: 0 }).tier,
    "MAJOR_ISSUES",
  );
  assert.equal(
    summarizeIntegrity({ eventTypes: ["SECOND_MONITOR_DETECTED"], flaggedSnapshots: 0 }).tier,
    "MAJOR_ISSUES",
  );
});

test("flagged snapshots escalate by count", () => {
  assert.equal(summarizeIntegrity({ eventTypes: [], flaggedSnapshots: 1 }).tier, "SOME_ISSUES");
  assert.equal(summarizeIntegrity({ eventTypes: [], flaggedSnapshots: 2 }).tier, "MAJOR_ISSUES");
});

test("event schema rejects unknown types", () => {
  assert.equal(integrityEventSchema.safeParse({ type: "TAB_HIDDEN" }).success, true);
  assert.equal(integrityEventSchema.safeParse({ type: "ANYTHING" }).success, false);
});
