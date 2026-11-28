import assert from "node:assert/strict";
import test from "node:test";
import { evaluateWindow } from "@/lib/rate-limit-window";

const rule = { limit: 3, windowSeconds: 60 };

test("allows the first request and opens a window", () => {
  const decision = evaluateWindow(null, 1_000_000, rule);
  assert.equal(decision.allowed, true);
  assert.deepEqual(decision.next, { count: 1, windowStart: 1_000_000 });
});

test("counts requests up to the limit then blocks", () => {
  let row = evaluateWindow(null, 1_000_000, rule).next;
  for (let attempt = 2; attempt <= 3; attempt += 1) {
    const decision = evaluateWindow(row, 1_000_000 + attempt * 1000, rule);
    assert.equal(decision.allowed, true);
    row = decision.next;
  }
  const blocked = evaluateWindow(row, 1_010_000, rule);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.retryAfterSeconds, 50);
  assert.deepEqual(blocked.next, row);
});

test("blocked requests do not extend the window", () => {
  const row = { count: 3, windowStart: 1_000_000 };
  const first = evaluateWindow(row, 1_030_000, rule);
  const second = evaluateWindow(first.next, 1_059_000, rule);
  assert.equal(first.allowed, false);
  assert.equal(second.allowed, false);
  assert.equal(second.retryAfterSeconds, 1);
});

test("opens a fresh window once the old one has expired", () => {
  const row = { count: 3, windowStart: 1_000_000 };
  const decision = evaluateWindow(row, 1_060_000, rule);
  assert.equal(decision.allowed, true);
  assert.deepEqual(decision.next, { count: 1, windowStart: 1_060_000 });
});

test("treats a window start in the future (clock skew) as expired", () => {
  const decision = evaluateWindow({ count: 3, windowStart: 2_000_000 }, 1_000_000, rule);
  assert.equal(decision.allowed, true);
  assert.equal(decision.next.count, 1);
});

test("a freshly inserted placeholder row (count 0, start 0) is allowed", () => {
  const decision = evaluateWindow({ count: 0, windowStart: 0 }, 5_000, rule);
  assert.equal(decision.allowed, true);
  assert.deepEqual(decision.next, { count: 1, windowStart: 5_000 });
});
