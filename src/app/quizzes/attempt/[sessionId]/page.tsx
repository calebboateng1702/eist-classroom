import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { QuizAnswerForm } from "@/app/quizzes/forms";
import { IntegrityMonitor } from "@/app/quizzes/integrity-monitor";
import { ProctoringCapture } from "@/app/quizzes/proctoring-capture";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { expireOverdueQuizQuestions } from "@/lib/quiz-attempt-progress";
import { z } from "zod";

const uuidSchema = z.string().uuid();
const questionSnapshotSchema = z.object({
  id: uuidSchema,
  prompt: z.string(),
  type: z.enum([
    "MULTIPLE_CHOICE",
    "TRUE_FALSE",
    "MULTIPLE_SELECT",
    "SHORT_ANSWER",
    "VIDEO_ANSWER",
  ]),
  points: z.number(),
  timeLimitSeconds: z.number(),
  options: z.array(
    z.object({
      id: uuidSchema,
      text: z.string(),
      isCorrect: z.boolean(),
    }),
  ),
});
const attemptSnapshotSchema = z.object({
  questions: z.array(questionSnapshotSchema),
});

export default function QuizAttemptPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  return (
    <Suspense fallback={<AttemptLoading />}>
      <QuizAttemptContent params={params} />
    </Suspense>
  );
}

async function QuizAttemptContent({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = await params;

const parsedId = uuidSchema.safeParse(sessionId);
if (!parsedId.success) {
  return <Unavailable message="This quiz attempt is unavailable." />;
}

const user = await getCurrentUser({
  activeQuizSessionId: parsedId.data,
});

if (!user) {
  redirect("/login");
}
  if (!user.permissions.includes("quizzes.take.own")) {
    return <Unavailable message="Your account does not have permission to take quizzes." />;
  }

  const advancedPastExpiredQuestions = await expireOverdueQuizQuestions(
    parsedId.data,
    user.id,
  );
  if (advancedPastExpiredQuestions) {
    redirect(`/quizzes/attempt/${parsedId.data}?expired=1`);
  }

  const session = await prisma.quizSession.findFirst({
    where: { id: parsedId.data, userId: user.id },
    select: {
      id: true,
      status: true,
      currentQuestionIndex: true,
      questionOrder: true,
      questionSnapshot: true,
      completedAt: true,
      webcamConsentGiven: true,
      quiz: {
        select: {
          title: true,
          showFinalScore: true,
          webcamProctoringEnabled: true,
          courseOffering: {
            select: {
              course: { select: { code: true, title: true } },
              academicClass: { select: { code: true } },
              academicYear: { select: { code: true } },
            },
          },
        },
      },
      result: {
        select: {
          totalScore: true,
          maximumScore: true,
          percentage: true,
          answeredCount: true,
          unansweredCount: true,
          manualReviewCount: true,
        },
      },
      questionAttempts: {
        where: { question: { type: { in: ["SHORT_ANSWER", "VIDEO_ANSWER"] } } },
        select: {
          pointsAwarded: true,
          manualFeedback: true,
          gradedAt: true,
          question: { select: { prompt: true, points: true, type: true } },
        },
      },
    },
  });
  if (!session) {
    return <Unavailable message="This quiz attempt is unavailable." />;
  }

  if (session.status !== "IN_PROGRESS") {
    return (
      <main className="min-h-screen bg-[#00381f] px-5 py-8 text-white sm:px-8 sm:py-10">
        <Header />
        <section className="mx-auto mt-8 max-w-3xl overflow-hidden rounded-3xl border border-slate-200 bg-white text-slate-900 shadow-xl">
          <div className="bg-gradient-to-br from-[#004b2b] via-[#006b3f] to-[#00381f] px-6 py-10 text-center text-white sm:px-10">
            <p className="text-sm font-bold uppercase tracking-[0.2em] text-[#f2d879]">
              Quiz complete
            </p>
            <h1 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">
              Nice work!
            </h1>
            <p className="mt-2 text-sm text-emerald-50">{session.quiz.title}</p>
          </div>
          {session.quiz.showFinalScore && session.result?.manualReviewCount ? (
            <p className="px-6 py-7 text-center text-sm leading-6 text-amber-900 sm:px-10">
              Your quiz is complete. Your written and video answers are awaiting lecturer review, and your
              score will be available after all answers are graded.
            </p>
          ) : session.quiz.showFinalScore && session.result ? (
            <div className="px-6 py-7 text-center sm:px-10">
              <p className="text-sm font-semibold uppercase tracking-wide text-slate-500">
                Your score
              </p>
              <p className="mt-2 text-4xl font-black tracking-tight text-[#006b3f]">
                {session.result.totalScore}
                <span className="text-2xl font-bold text-slate-400">
                  {" "}/ {session.result.maximumScore}
                </span>
              </p>
              <p className="mt-3 text-sm text-slate-600">
                {session.result.percentage.toFixed(1)}% ·{" "}
                {session.result.answeredCount} answered ·{" "}
                {session.result.unansweredCount} unanswered
              </p>
            </div>
          ) : (
            <p className="px-6 py-7 text-center text-sm text-slate-600 sm:px-10">
              Your instructor has hidden the final score. Contact them if you
              have questions about your result.
            </p>
          )}
          {session.quiz.showFinalScore &&
          session.result?.manualReviewCount === 0 &&
          session.questionAttempts.some((attempt) => attempt.gradedAt) ? (
            <section className="space-y-3 px-6 pb-3 sm:px-10" aria-labelledby="lecturer-feedback-heading">
              <h2 id="lecturer-feedback-heading" className="text-left text-lg font-semibold">
                Lecturer feedback
              </h2>
              {session.questionAttempts
                .filter((attempt) => attempt.gradedAt)
                .map((attempt, index) => (
                  <article key={`${attempt.question.prompt}-${index}`} className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-left">
                    <p className="text-sm font-semibold text-slate-900">
                      {attempt.question.type === "VIDEO_ANSWER" ? "Video answer · " : ""}
                      {attempt.question.prompt}
                    </p>
                    <p className="mt-1 text-sm text-slate-600">
                      Score: {attempt.pointsAwarded}/{attempt.question.points}
                    </p>
                    {attempt.manualFeedback ? (
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">
                        {attempt.manualFeedback}
                      </p>
                    ) : null}
                  </article>
                ))}
            </section>
          ) : null}
          <Link
            href="/quizzes"
            className="mx-6 mb-7 inline-flex rounded-xl bg-[#006b3f] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#005531] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#006b3f] sm:mx-10"
          >
            Return to quizzes
          </Link>
        </section>
      </main>
    );
  }

  const order = z.array(uuidSchema).safeParse(session.questionOrder);
  const snapshot = attemptSnapshotSchema.safeParse(session.questionSnapshot);
  if (
    !order.success ||
    !snapshot.success ||
    order.data.length !== snapshot.data.questions.length
  ) {
    return (
      <Unavailable message="The attempt data is invalid. Contact your instructor for help." />
    );
  }

  const questionId = order.data[session.currentQuestionIndex];
  const question = snapshot.data.questions.find(({ id }) => id === questionId);
  if (!question) {
    return <Unavailable message="The current quiz question is unavailable." />;
  }

  const attempt = await prisma.quizQuestionAttempt.findUnique({
    where: {
      quizSessionId_questionId: {
        quizSessionId: session.id,
        questionId: question.id,
      },
    },
    select: { deadlineAt: true, submittedAt: true },
  });
  if (!attempt || attempt.submittedAt) {
    return (
      <Unavailable message="The current question could not be loaded. Refresh the page to continue." />
    );
  }

  return (
    <main className="min-h-screen bg-[#00381f] px-4 py-5 text-white sm:px-8 sm:py-8">
      <Header />
      <section className="mx-auto mt-8 max-w-4xl">
        <IntegrityMonitor sessionId={session.id} />
        <ProctoringCapture
          sessionId={session.id}
          enabled={
            session.quiz.webcamProctoringEnabled &&
            session.webcamConsentGiven
          }
        />
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#f2d879]">
              {session.quiz.courseOffering.course.code} ·{" "}
              {session.quiz.courseOffering.academicClass.code} ·{" "}
              {session.quiz.courseOffering.academicYear.code}
            </p>
            <h1 className="mt-2 text-xl font-bold tracking-tight sm:text-2xl">
              {session.quiz.title}
            </h1>
          </div>
          <p className="rounded-full border border-white/15 bg-white/10 px-4 py-2 text-sm font-bold text-white/90">
            Question {session.currentQuestionIndex + 1} of {order.data.length}
          </p>
        </div>
        <div
          className="mb-5 h-2 overflow-hidden rounded-full bg-white/15"
          role="progressbar"
          aria-label="Quiz progress"
          aria-valuemin={0}
          aria-valuemax={order.data.length}
          aria-valuenow={session.currentQuestionIndex + 1}
        >
          <div
            className="h-full rounded-full bg-[#d6ad2b] transition-[width]"
            style={{
              width: `${((session.currentQuestionIndex + 1) / order.data.length) * 100}%`,
            }}
          />
        </div>
        <div className="rounded-3xl border border-white/10 bg-white/[0.07] p-5 shadow-2xl backdrop-blur sm:p-8">
          <div className="rounded-2xl bg-white p-5 text-[#17213d] shadow-inner sm:p-8">
            <p className="mb-3 text-xs font-extrabold uppercase tracking-[0.16em] text-[#005531]">
              Your question
            </p>
            <div className="whitespace-pre-wrap text-xl font-extrabold leading-snug sm:text-2xl">
              {question.prompt}
            </div>
          </div>
          <QuizAnswerForm
            key={`${session.id}-${session.currentQuestionIndex}`}
            sessionId={session.id}
            questionIndex={session.currentQuestionIndex}
            question={{
              prompt: question.prompt,
              type: question.type,
              options: question.options.map(({ id, text }) => ({ id, text })),
            }}
            deadline={attempt.deadlineAt.toISOString()}
            durationSeconds={question.timeLimitSeconds}
          />
        </div>
      </section>
    </main>
  );
}

function Header() {
  return (
    <header className="flex items-center justify-between">
      <div>
        <Link href="/" className="text-xs font-semibold tracking-wide text-[#f2d879]">
          EIST CLASSROOM
        </Link>
        <p className="mt-1 text-sm text-white/65">Solo quiz challenge</p>
      </div>
      <Link
        href="/quizzes"
        className="rounded-lg border border-white/20 px-3 py-2 text-sm font-semibold text-white/90 transition hover:bg-white/10"
      >
        Quizzes
      </Link>
    </header>
  );
}

function Unavailable({ message }: { message: string }) {
  return (
    <main className="min-h-screen bg-[#00381f] px-5 py-8 text-white sm:px-8 sm:py-10">
      <Header />
      <section className="mx-auto mt-8 max-w-3xl rounded-xl border border-slate-200 bg-white p-6 text-slate-900">
        <h1 className="text-lg font-semibold">Attempt unavailable</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">{message}</p>
        <Link
          href="/quizzes"
          className="mt-5 inline-flex text-sm font-semibold text-blue-800 underline"
        >
          Return to quizzes
        </Link>
      </section>
    </main>
  );
}

function AttemptLoading() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-10" aria-busy="true">
      <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
      <div className="mt-8 h-64 animate-pulse rounded-xl bg-slate-100" />
      <span className="sr-only">Loading quiz attempt</span>
    </main>
  );
}
