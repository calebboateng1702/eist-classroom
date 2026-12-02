import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import {
  CreateQuizForm,
  GradeShortAnswerForm,
  PublishQuizButton,
  StartQuizButton,
} from "@/app/quizzes/forms";
import { getCurrentUser } from "@/lib/current-user";
import { isAiSupportedMaterial } from "@/lib/course-material-ai";
import { prisma } from "@/lib/prisma";
import { WorkspaceHeader as WorkspaceNavigationHeader } from "@/app/workspace-header";

export default function QuizzesPage() {
  return (
    <Suspense fallback={<QuizzesLoading />}>
      <QuizzesContent />
    </Suspense>
  );
}

async function QuizzesContent() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const canManage =
    user.permissions.includes("quizzes.manage") ||
    user.permissions.includes("quizzes.manage.assigned");
  if (canManage) {
    return (
      <StaffQuizzes
        userId={user.id}
        manageAll={user.permissions.includes("quizzes.manage")}
        viewAllResults={user.permissions.includes("quizzes.results.all")}
        viewAssignedResults={user.permissions.includes("quizzes.results.assigned")}
      />
    );
  }
  if (user.permissions.includes("quizzes.take.own")) {
    return <StudentQuizzes userId={user.id} />;
  }

  return (
    <main className="mx-auto max-w-xl px-5 py-20">
      <h1 className="text-xl font-semibold">Quizzes unavailable</h1>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        Your account does not have quiz access. Ask an administrator if you need
        this feature.
      </p>
      <BackLink />
    </main>
  );
}

async function StaffQuizzes({
  userId,
  manageAll,
  viewAllResults,
  viewAssignedResults,
}: {
  userId: string;
  manageAll: boolean;
  viewAllResults: boolean;
  viewAssignedResults: boolean;
}) {
  const offerings = await prisma.courseOffering.findMany({
    where: {
      course: { isActive: true },
      academicClass: { isActive: true },
      ...(manageAll ? {} : { staff: { some: { userId } } }),
    },
    select: {
      id: true,
      course: { select: { code: true, title: true } },
      academicClass: { select: { code: true } },
      academicYear: { select: { code: true } },
      semester: { select: { name: true } },
    },
    orderBy: [
      { academicYear: { startsAt: "desc" } },
      { course: { code: "asc" } },
    ],
  });
  const materials = offerings.length
    ? await prisma.learningMaterial.findMany({
        where: {
          courseOfferingId: { in: offerings.map(({ id }) => id) },
          fileName: { not: null },
          fileUrl: { not: null },
        },
        select: {
          id: true,
          title: true,
          fileName: true,
          courseOfferingId: true,
        },
        orderBy: { createdAt: "desc" },
        take: 500,
      }).then((items) =>
        items.filter((item) => item.fileName && isAiSupportedMaterial(item.fileName)),
      )
    : [];
  const assignedResultOfferings = viewAssignedResults
    ? await prisma.courseStaff.findMany({
        where: { userId },
        select: { courseOfferingId: true },
      }).then((staff) => new Set(staff.map(({ courseOfferingId }) => courseOfferingId)))
    : new Set<string>();
  const canViewResultsForOffering = (courseOfferingId: string) =>
    viewAllResults || (viewAssignedResults && assignedResultOfferings.has(courseOfferingId));
  const quizzes = offerings.length
    ? await prisma.quiz.findMany({
        where: {
          courseOfferingId: { in: offerings.map(({ id }) => id) },
        },
        select: {
          id: true,
          title: true,
          instructions: true,
          status: true,
          availableFrom: true,
          availableUntil: true,
          showFinalScore: true,
          randomiseQuestions: true,
          createdAt: true,
          courseOffering: {
            select: {
              id: true,
              course: { select: { code: true, title: true } },
              academicClass: { select: { code: true } },
              academicYear: { select: { code: true } },
              semester: { select: { name: true } },
            },
          },
          questions: {
            select: {
              id: true,
              prompt: true,
              type: true,
              points: true,
              timeLimitSeconds: true,
              options: {
                select: { id: true, text: true, isCorrect: true },
                orderBy: { position: "asc" },
              },
            },
            orderBy: { position: "asc" },
            take: 30,
          },
          attempts: {
            select: {
              id: true,
              status: true,
              startedAt: true,
              completedAt: true,
              user: {
                select: {
                  firstName: true,
                  lastName: true,
                  studentProfile: { select: { studentNumber: true } },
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
            },
            orderBy: { startedAt: "desc" },
            take: 200,
          },
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      })
    : [];
  const attemptIds = quizzes
    .filter((quiz) => canViewResultsForOffering(quiz.courseOffering.id))
    .flatMap((quiz) => quiz.attempts.map(({ id }) => id));
  const theoryAnswers = attemptIds.length
    ? await prisma.quizQuestionAttempt.findMany({
        where: {
          quizSessionId: { in: attemptIds },
          question: { type: "SHORT_ANSWER" },
          submittedAt: { not: null },
          timedOut: false,
        },
        select: {
          id: true,
          quizSessionId: true,
          questionId: true,
          response: true,
          pointsAwarded: true,
          manualFeedback: true,
          gradedAt: true,
          question: {
            select: { prompt: true, points: true, answerGuide: true },
          },
        },
        orderBy: { submittedAt: "desc" },
      })
    : [];
  const theoryAnswersBySession = new Map<string, typeof theoryAnswers>();
  for (const answer of theoryAnswers) {
    const answers = theoryAnswersBySession.get(answer.quizSessionId) ?? [];
    answers.push(answer);
    theoryAnswersBySession.set(answer.quizSessionId, answers);
  }
  return (
    <main className="workspace-page mx-auto min-h-screen max-w-6xl px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
      <WorkspaceHeader subtitle="Quiz management" />
      <div className="mt-7 grid gap-6">
        <CreateQuizForm offerings={offerings} materials={materials} />
        <section>
          <div className="mb-4">
            <h1 className="text-xl font-semibold">Quizzes and results</h1>
            <p className="mt-1 text-sm text-slate-500">
              Answers are timed, submitted in sequence, and scored on the
              server. The correct options remain private.
            </p>
          </div>
          {quizzes.length ? (
            <div className="space-y-5">
              {quizzes.map((quiz) => (
                <article
                  key={quiz.id}
                  className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
                >
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-semibold">{quiz.title}</h2>
                        <StatusBadge status={quiz.status} />
                      </div>
                      <p className="mt-1 text-sm text-slate-600">
                        {quiz.courseOffering.course.code} —{" "}
                        {quiz.courseOffering.course.title}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {quiz.courseOffering.academicClass.code},{" "}
                        {quiz.courseOffering.academicYear.code},{" "}
                        {quiz.courseOffering.semester.name}
                      </p>
                      <p className="mt-2 text-xs text-slate-500">
                        {quiz.questions.length} questions
                        {quiz.availableFrom
                          ? ` · Opens ${formatDate(quiz.availableFrom)} (GMT)`
                          : ""}
                        {quiz.availableUntil
                          ? ` · Closes ${formatDate(quiz.availableUntil)} (GMT)`
                          : ""}
                      </p>
                    </div>
                    <p className="text-xs text-slate-500">
                      {quiz.attempts.length} attempt
                      {quiz.attempts.length === 1 ? "" : "s"}
                    </p>
                  </div>
                  {quiz.instructions ? (
                    <p className="mt-4 whitespace-pre-wrap rounded-lg bg-slate-50 p-4 text-sm leading-6 text-slate-700">
                      {quiz.instructions}
                    </p>
                  ) : null}
                  {quiz.status === "DRAFT" ? (
                    <PublishQuizButton quizId={quiz.id} />
                  ) : null}

                  {canViewResultsForOffering(quiz.courseOffering.id) && quiz.attempts.length ? (
                    <div className="mt-5 border-t border-slate-100 pt-4">
                      <h3 className="text-sm font-semibold">Student attempts</h3>
                      <div className="mt-3 space-y-2">
                        {quiz.attempts.map((attempt) => (
                          <div key={attempt.id} className="space-y-2">
                            <div className="flex flex-col justify-between gap-2 rounded-lg bg-slate-50 px-3 py-3 sm:flex-row sm:items-center">
                              <div>
                                <p className="text-sm font-medium">
                                  {attempt.user.firstName} {attempt.user.lastName}
                                </p>
                                <p className="text-xs text-slate-500">
                                  {attempt.user.studentProfile?.studentNumber ??
                                    "Student profile unavailable"}{" "}
                                  · Started {formatDate(attempt.startedAt)}
                                </p>
                              </div>
                              <div className="text-sm sm:text-right">
                                <p className="font-medium">
                                  {attempt.status.replaceAll("_", " ")}
                                  {attempt.result && attempt.result.manualReviewCount === 0
                                    ? ` · ${attempt.result.totalScore}/${attempt.result.maximumScore} (${attempt.result.percentage.toFixed(1)}%)`
                                    : ""}
                                </p>
                                {attempt.result ? (
                                  <p className="text-xs text-slate-500">
                                    {attempt.result.answeredCount} answered ·{" "}
                                    {attempt.result.unansweredCount} unanswered
                                    {attempt.result.manualReviewCount
                                      ? ` · ${attempt.result.manualReviewCount} theory answer(s) to grade`
                                      : ""}
                                  </p>
                                ) : null}
                              </div>
                            </div>
                            {theoryAnswersBySession.get(attempt.id)?.map((answer) => (
                              typeof answer.response === "string" && answer.response.trim() ? (
                                <GradeShortAnswerForm
                                  key={answer.id}
                                  quizSessionId={attempt.id}
                                  questionId={answer.questionId}
                                  prompt={answer.question.prompt}
                                  answer={answer.response}
                                  points={answer.question.points}
                                  answerGuide={answer.question.answerGuide}
                                  currentScore={answer.pointsAwarded}
                                  currentFeedback={answer.manualFeedback ?? ""}
                                  isGraded={Boolean(answer.gradedAt)}
                                />
                              ) : null
                            ))}
                          </div>
                        ))}
                        {quiz.attempts.length >= 200 ? (
                          <p className="text-xs text-slate-500">
                            Showing the latest 200 attempts.
                          </p>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          ) : (
            <EmptyState>No quizzes exist for your course offerings yet.</EmptyState>
          )}
        </section>
      </div>
    </main>
  );
}

async function StudentQuizzes({ userId }: { userId: string }) {
  const student = await prisma.student.findFirst({
    where: {
      userId,
      user: {
        status: "ACTIVE",
        userRoles: { some: { role: { name: "STUDENT" } } },
      },
    },
    select: { id: true, studentNumber: true },
  });
  if (!student) {
    return (
      <main className="workspace-page mx-auto min-h-screen max-w-4xl px-5 py-8 sm:px-8 sm:py-10">
        <WorkspaceHeader subtitle="Student quizzes" />
        <EmptyState>
          Your account does not have an active student profile. Contact your
          administrator.
        </EmptyState>
      </main>
    );
  }

  const enrollments = await prisma.classEnrollment.findMany({
    where: { studentId: student.id, isActive: true },
    select: { classId: true, academicYearId: true },
  });
  const enrolledClasses = enrollments.map(({ classId, academicYearId }) => ({
    classId,
    academicYearId,
  }));
  const now = new Date();
  const quizzes = enrolledClasses.length
    ? await prisma.quiz.findMany({
        where: {
          status: "PUBLISHED",
        OR: [
          {
            AND: [
              { OR: [{ availableFrom: null }, { availableFrom: { lte: now } }] },
              { OR: [{ availableUntil: null }, { availableUntil: { gt: now } }] },
            ],
          },
          { attempts: { some: { userId } } },
        ],
        courseOffering: {
            OR: enrolledClasses,
            course: { isActive: true },
            academicClass: { isActive: true },
          },
        },
        select: {
          id: true,
          title: true,
          instructions: true,
          availableFrom: true,
          availableUntil: true,
          showFinalScore: true,
          questions: { select: { id: true }, take: 30 },
          attempts: {
            where: { userId: userId },
            select: {
              id: true,
              status: true,
              startedAt: true,
              completedAt: true,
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
            },
            orderBy: { startedAt: "desc" },
            take: 1,
          },
          courseOffering: {
            select: {
              course: { select: { code: true, title: true } },
              academicClass: { select: { code: true } },
              academicYear: { select: { code: true } },
              semester: { select: { name: true } },
            },
          },
        },
        orderBy: [{ availableUntil: "asc" }, { createdAt: "desc" }],
        take: 100,
      })
    : [];

  return (
    <main className="workspace-page mx-auto min-h-screen max-w-4xl px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
      <WorkspaceHeader subtitle={`Quizzes · ${student.studentNumber}`} />
      <section className="mt-7">
        <h1 className="text-xl font-semibold">Available quizzes</h1>
        <p className="mt-1 text-sm text-slate-500">
          Each quiz allows one attempt. You can resume an in-progress attempt,
          but cannot retake a quiz after your attempt has ended.
        </p>
        {quizzes.length ? (
          <div className="mt-4 space-y-4">
            {quizzes.map((quiz) => {
              const latestAttempt = quiz.attempts[0];
              const isAvailable =
                (!quiz.availableFrom || quiz.availableFrom <= now) &&
                (!quiz.availableUntil || quiz.availableUntil > now);
              return (
                <article
                  key={quiz.id}
                  className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="font-semibold">{quiz.title}</h2>
                      <p className="mt-1 text-sm text-slate-600">
                        {quiz.courseOffering.course.code} —{" "}
                        {quiz.courseOffering.course.title}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {quiz.courseOffering.academicClass.code},{" "}
                        {quiz.courseOffering.academicYear.code},{" "}
                        {quiz.courseOffering.semester.name} ·{" "}
                        {quiz.questions.length} questions
                      </p>
                      {quiz.availableUntil ? (
                        <p className="mt-2 text-xs text-slate-500">
                          Closes {formatDate(quiz.availableUntil)} (Ghana time, GMT)
                        </p>
                      ) : null}
                    </div>
                    {latestAttempt ? (
                      <StatusBadge status={latestAttempt.status} />
                    ) : null}
                  </div>
                  {quiz.instructions ? (
                    <p className="mt-4 whitespace-pre-wrap rounded-lg bg-slate-50 p-4 text-sm leading-6 text-slate-700">
                      {quiz.instructions}
                    </p>
                  ) : null}
                  {latestAttempt?.result && latestAttempt.result.manualReviewCount > 0 ? (
                    <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4">
                      <p className="text-sm font-semibold text-amber-950">
                        Your theory answers are awaiting lecturer review.
                      </p>
                      <p className="mt-1 text-sm text-amber-900">
                        Your score will be available after all written answers are graded.
                      </p>
                    </div>
                  ) : latestAttempt?.result ? (
                    <div className="mt-4 rounded-lg border border-blue-100 bg-blue-50 p-4">
                      <p className="text-sm font-semibold text-blue-950">
                        {quiz.showFinalScore
                          ? `Your score: ${latestAttempt.result.totalScore}/${latestAttempt.result.maximumScore} (${latestAttempt.result.percentage.toFixed(1)}%)`
                          : "Your quiz is complete. Your instructor has hidden the final score."}
                      </p>
                    </div>
                  ) : null}
                  {latestAttempt?.status === "IN_PROGRESS" ? (
                    <Link
                      href={`/quizzes/attempt/${latestAttempt.id}`}
                      className="mt-4 inline-flex rounded-lg bg-[#006b3f] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#005531]"
                    >
                      Resume quiz
                    </Link>
                  ) : latestAttempt ? (
                    <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
                      Attempt used ({latestAttempt.status.replaceAll("_", " ").toLowerCase()}).
                      Retakes are not allowed.
                    </p>
                  ) : isAvailable ? (
                    <StartQuizButton quizId={quiz.id} />
                  ) : (
                    <p className="mt-4 text-sm text-slate-500">
                      This quiz is closed.
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        ) : (
          <EmptyState>
            No published quizzes are currently available for your active
            enrolments.
          </EmptyState>
        )}
      </section>
    </main>
  );
}

function WorkspaceHeader({ subtitle }: { subtitle: string }) {
  return <WorkspaceNavigationHeader subtitle={subtitle} />;
}

function BackLink() {
  return (
    <Link
      href="/"
      className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-white"
    >
      Overview
    </Link>
  );
}

function StatusBadge({ status }: { status: string }) {
  const color =
    status === "PUBLISHED" || status === "COMPLETED"
      ? "bg-emerald-50 text-emerald-800"
      : status === "DRAFT" || status === "ABANDONED"
        ? "bg-slate-100 text-slate-600"
        : status === "TIMED_OUT"
          ? "bg-amber-50 text-amber-800"
          : "bg-blue-50 text-blue-800";
  return (
    <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${color}`}>
      {status.replaceAll("_", " ")}
    </span>
  );
}

function EmptyState({ children }: { children: ReactNode }) {
  return (
    <p className="mt-3 rounded-xl border border-slate-200 bg-white px-4 py-5 text-sm text-slate-500">
      {children}
    </p>
  );
}

function QuizzesLoading() {
  return (
    <main className="mx-auto max-w-4xl px-5 py-10" aria-busy="true">
      <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
      <div className="mt-8 h-48 animate-pulse rounded-xl bg-slate-100" />
      <span className="sr-only">Loading quizzes</span>
    </main>
  );
}

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("en-GH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Accra",
  }).format(date);
}
