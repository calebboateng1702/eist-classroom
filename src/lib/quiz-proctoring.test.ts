import assert from "node:assert/strict";
import test from "node:test";
import {
  addQuizMediaRetentionDays,
  hasSupportedVideoSignature,
  isSupportedVideoContentType,
  parseProctoringFlags,
} from "./quiz-proctoring";

test("parses only the four advisory proctoring flags", () => {
  assert.deepEqual(
    parseProctoringFlags(
      '{"extraPerson":true,"secondDevice":false,"cameraBlocked":false,"notInFrame":false}',
    ),
    {
      extraPerson: true,
      secondDevice: false,
      cameraBlocked: false,
      notInFrame: false,
    },
  );
  assert.throws(
    () => parseProctoringFlags('{"extraPerson":"yes"}'),
    /invalid proctoring data/i,
  );
  assert.throws(
    () => parseProctoringFlags(
      '{"extraPerson":false,"secondDevice":false,"cameraBlocked":false,"notInFrame":false,"identity":"student"}',
    ),
    /invalid proctoring data/i,
  );
});

test("accepts supported video MIME types only with matching container signatures", () => {
  assert.equal(isSupportedVideoContentType("video/webm;codecs=vp8,opus"), true);
  assert.equal(isSupportedVideoContentType("video/mp4"), true);
  assert.equal(isSupportedVideoContentType("application/octet-stream"), false);
  assert.equal(
    hasSupportedVideoSignature("video/webm", Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3])),
    true,
  );
  assert.equal(
    hasSupportedVideoSignature(
      "video/mp4",
      Uint8Array.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]),
    ),
    true,
  );
  assert.equal(
    hasSupportedVideoSignature("video/mp4", Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0])),
    false,
  );
});

test("adds media retention in UTC calendar days", () => {
  const started = new Date("2026-03-07T22:30:00.000Z");
  assert.equal(
    addQuizMediaRetentionDays(started).toISOString(),
    "2026-04-06T22:30:00.000Z",
  );
  assert.equal(started.toISOString(), "2026-03-07T22:30:00.000Z");
});
