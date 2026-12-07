/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from "node:assert/strict";
import test, { before } from "node:test";

// The module needs the generated Prisma client; skip when it is unavailable.
type ProgressModule = typeof import("./quiz-attempt-progress");
let mod: ProgressModule | null = null;
before(async () => {
  process.env.DATABASE_URL ??= "postgresql://test:test@localhost:5432/test";
  try {
    mod = await import("./quiz-attempt-progress");
  } catch {
    mod = null;
  }
});
function api() {
  if (!mod) throw new Error("Prisma client is not generated; run `npx prisma generate`.");
  return mod;
}

const Q = [
  "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
  "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
];
const O1 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const O2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2";
const O3 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3";
const deadline = new Date("2026-12-05T10:00:00Z");

function makeTx(opts: { type?: string; draft?: unknown; video?: Record<string, Date | string | null> }) {
  const type = opts.type ?? "MULTIPLE_CHOICE";
  const log: Array<{ op: string; data?: any }> = [];
  const state = {
    session: {
      id: "s", quizId: "q", status: "IN_PROGRESS", currentQuestionIndex: 0,
      questionOrder: Q,
      questionSnapshot: { questions: [
        { id: Q[0], prompt: "p1", type, points: 2, timeLimitSeconds: 30,
          options: type === "VIDEO_ANSWER" || type === "SHORT_ANSWER" ? [] : [
            { id: O1, text: "a", isCorrect: true }, { id: O2, text: "b", isCorrect: false }, { id: O3, text: "c", isCorrect: true }] },
        { id: Q[1], prompt: "p2", type: "MULTIPLE_CHOICE", points: 1, timeLimitSeconds: 45,
          options: [{ id: O1, text: "a", isCorrect: true }] },
      ] },
      questionAttempts: [{
        id: "att1", questionId: Q[0], deadlineAt: deadline, videoStorageKey: null,
        videoUploadedAt: null, videoUploadStartedAt: null, draftResponse: opts.draft ?? null,
        ...(opts.video ?? {}),
      }],
    } as any,
    submitted: false,
  };
  const tx: any = {
    quizSession: {
      findFirst: async () => ({ ...state.session, questionAttempts: state.submitted ? [] : state.session.questionAttempts }),
      updateMany: async ({ data }: any) => { log.push({ op: "session.update", data }); state.session.currentQuestionIndex = data.currentQuestionIndex; return { count: 1 }; },
    },
    quizQuestionAttempt: {
      updateMany: async ({ where, data }: any) => {
        if (where.id === "att1") { if (state.submitted) return { count: 0 }; state.submitted = true; log.push({ op: "attempt.update", data }); return { count: 1 }; }
        return { count: 0 };
      },
      create: async ({ data }: any) => { log.push({ op: "attempt.create", data }); return { id: "att2" }; },
      findMany: async () => [],
    },
    quizEvent: { create: async ({ data }: any) => { log.push({ op: "event", data }); return {}; } },
    quizProctoringSnapshot: { updateMany: async () => ({ count: 0 }) },
    quizResult: { create: async () => ({}) },
    auditLog: { create: async ({ data }: any) => { log.push({ op: "audit", data }); return {}; } },
  };
  return { tx, log };
}
const run = (tx: any, over: any = {}) => api().recordQuizQuestionAnswer(tx, {
  sessionId: "s", userId: "u", questionIndex: 0, optionIds: [], now: new Date(deadline.getTime() - 5000), ...over });
const find = (log: any[], op: string) => log.find((e) => e.op === op)?.data;

test("on-time submission is graded and next question starts now", async () => {
  const { tx, log } = makeTx({});
  const now = new Date(deadline.getTime() - 5000);
  const r = await run(tx, { optionIds: [O1, O3], now });
  assert.equal(r.timedOut, false); assert.equal(r.autoSubmitted, false); assert.equal(r.isCorrect, true);
  assert.equal(find(log, "attempt.create").startedAt.getTime(), now.getTime());
  assert.equal(r.next?.questionIndex, 1);
  assert.equal(r.next?.question.options[0].id, O1);
  assert.ok(!("isCorrect" in (r.next!.question.options[0] as object)));
});

test("selected but unsubmitted answer is auto-submitted from the saved draft", async () => {
  const { tx, log } = makeTx({ type: "MULTIPLE_SELECT", draft: { optionIds: [O1, O3], answerText: "" } });
  const now = new Date(deadline.getTime() + 2000);
  // the late payload says something else: it must be ignored
  const r = await run(tx, { optionIds: [O2], now });
  assert.equal(r.autoSubmitted, true); assert.equal(r.timedOut, false); assert.equal(r.isCorrect, true);
  const upd = find(log, "attempt.update");
  assert.deepEqual(upd.response, [O1, O3]);
  assert.equal(upd.submittedAt.getTime(), deadline.getTime());
  assert.equal(find(log, "attempt.create").startedAt.getTime(), deadline.getTime());
  assert.equal(log.find((e) => e.op === "event")!.data.eventType, "QUESTION_AUTO_SUBMITTED");
});

test("no draft at the deadline records an empty timed-out response", async () => {
  const { tx, log } = makeTx({});
  const r = await run(tx, { optionIds: [O1], now: new Date(deadline.getTime() + 1000) });
  assert.equal(r.timedOut, true); assert.equal(r.autoSubmitted, false);
  assert.equal(find(log, "attempt.update").isCorrect, false);
  assert.equal(log.find((e) => e.op === "event")!.data.eventType, "QUESTION_TIMED_OUT");
});

test("an answer is recorded exactly once", async () => {
  const { tx } = makeTx({});
  await run(tx, { optionIds: [O1] });
  await assert.rejects(run(tx, { optionIds: [O1] }), api().QuizAlreadyHandledError);
});

test("short-answer draft text is preserved for lecturer review", async () => {
  const { tx, log } = makeTx({ type: "SHORT_ANSWER", draft: { optionIds: [], answerText: " half written " } });
  const r = await run(tx, { now: new Date(deadline.getTime() + 500) });
  assert.equal(r.autoSubmitted, true);
  assert.equal(find(log, "attempt.update").response, "half written");
  assert.equal(find(log, "attempt.update").timedOut, false);
});

test("video confirmed after the deadline but started in time is accepted", async () => {
  const { tx, log } = makeTx({ type: "VIDEO_ANSWER", video: {
    videoStorageKey: "k", videoUploadStartedAt: new Date(deadline.getTime() - 3000), videoUploadedAt: new Date(deadline.getTime() + 20000) } });
  const now = new Date(deadline.getTime() + 21000);
  const r = await run(tx, { now });
  assert.equal(r.timedOut, false);
  assert.deepEqual(find(log, "attempt.update").response, { kind: "video" });
  assert.equal(find(log, "attempt.update").submittedAt.getTime(), now.getTime());
  assert.equal(find(log, "attempt.create").startedAt.getTime(), now.getTime());
});

test("video still uploading inside the grace window waits", async () => {
  const { tx } = makeTx({ type: "VIDEO_ANSWER", video: { videoStorageKey: "k", videoUploadStartedAt: new Date(deadline.getTime() - 3000) } });
  await assert.rejects(run(tx, { now: new Date(deadline.getTime() + 30000) }), api().QuizVideoPendingError);
});

test("video that never started uploading in time times out", async () => {
  const { tx, log } = makeTx({ type: "VIDEO_ANSWER" });
  const r = await run(tx, { now: new Date(deadline.getTime() + 1000) });
  assert.equal(r.timedOut, true);
  assert.ok(find(log, "attempt.update").response !== undefined);
});

test("video upload that outlives the grace window times out", async () => {
  const { tx } = makeTx({ type: "VIDEO_ANSWER", video: { videoStorageKey: "k", videoUploadStartedAt: new Date(deadline.getTime() - 3000) } });
  const r = await run(tx, { now: new Date(deadline.getTime() + 95000) });
  assert.equal(r.timedOut, true);
});
