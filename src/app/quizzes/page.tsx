import Link from "next/link";
import Image from "next/image";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import {
  CreateQuizForm,
  GradeShortAnswerForm,
  PublishQuizButton,
  ProctoringSnapshotReviewForm,
  StartQuizButton,
} from "@/app/quizzes/forms";
import { getCurrentUser } from "@/lib/current-user";
import { isAiSupportedMaterial } from "@/lib/course-material-ai";
import {
  INTEGRITY_EVENT_TYPES,
  TIER_LABELS,
  summarizeIntegrity,
} from "@/lib/quiz-integrity";
import { readProctoringFlags } from "@/lib/quiz-proctoring";
import { prisma } from "@/lib/prisma";
import { WorkspaceHeader as WorkspaceNavigationHeader } from "@/app/workspace-header";
import { PageSkeleton } from "@/components/ui/workspace-skeleton";

export default function QuizzesPage({ searchParams }: { searchParams: Promise<{ quiz?: string; page?: string; q?: string; status?: string }> }) {
  return (
    <Suspense fallback={<QuizzesLoading />}>
      <QuizzesContent searchParams={searchParams} />
    </Suspense>
  );
}

async function QuizzesContent({ searchParams }: { searchParams: Promise<{ quiz?: string; page?: string; q?: string; status?: string }> }) {
  const params = await searchParams;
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
        searchParams={params}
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
  searchParams,
}: {
  userId: string;
  manageAll: boolean;
  viewAllResults: boolean;
  viewAssignedResults: boolean;
  searchParams: { quiz?: string; page?: string; q?: string; status?: string };
}) {
  const PAGE_SIZE = 25;
  const requestedQuizId = searchParams.quiz?.trim() ?? "";
  const selectedQuizId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestedQuizId) ? requestedQuizId : "";
  const parsedPage = Number.parseInt(searchParams.page ?? "1", 10);
  const page = Number.isFinite(parsedPage) ? Math.max(1, parsedPage) : 1;
  const search = (searchParams.q ?? "").trim().slice(0, 80);
  const allowedStatuses = ["IN_PROGRESS", "COMPLETED", "TIMED_OUT", "ABANDONED"];
  const statusFilter = allowedStatuses.includes(searchParams.status ?? "") ? searchParams.status : "";
  const attemptWhere = {
    ...(statusFilter ? { status: statusFilter as "IN_PROGRESS" | "COMPLETED" | "TIMED_OUT" | "ABANDONED" } : {}),
    ...(search ? { user: { OR: [
      { firstName: { contains: search, mode: "insensitive" as const } },
      { lastName: { contains: search, mode: "insensitive" as const } },
      { studentProfile: { is: { studentNumber: { contains: search, mode: "insensitive" as const } } } },
    ] } } : {}),
  };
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
  const selectedQuizOffering = selectedQuizId
    ? await prisma.quiz.findFirst({
        where: {
          id: selectedQuizId,
          courseOfferingId: { in: offerings.map(({ id }) => id) },
        },
        select: { courseOfferingId: true },
      })
    : null;
  const shouldLoadAttempts = Boolean(
    selectedQuizOffering && canViewResultsForOffering(selectedQuizOffering.courseOfferingId),
  );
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
          webcamProctoringEnabled: true,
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
          _count: { select: { attempts: true } },
          attempts: {
            where: shouldLoadAttempts ? { ...attemptWhere, quizId: selectedQuizId } : undefined,
            select: {
              id: true,
              status: true,
              startedAt: true,
              completedAt: true,
              webcamConsentGiven: true,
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
            skip: shouldLoadAttempts ? (page - 1) * PAGE_SIZE : 0,
            take: shouldLoadAttempts ? PAGE_SIZE : 0,
          },
        },
        orderBy: { createdAt: "desc" },
        take: 50,
      })
    : [];
  const selectedQuiz = quizzes.find((quiz) => quiz.id === selectedQuizId);
  const canReviewSelectedQuiz = Boolean(selectedQuiz && canViewResultsForOffering(selectedQuiz.courseOffering.id));
  const totalMatchingAttempts = canReviewSelectedQuiz
    ? await prisma.quizSession.count({ where: { quizId: selectedQuizId, ...attemptWhere } })
    : 0;
  const totalPages = Math.max(1, Math.ceil(totalMatchingAttempts / PAGE_SIZE));
  const attemptStatusGroups = canReviewSelectedQuiz
    ? await prisma.quizSession.groupBy({
        by: ["status"],
        where: { quizId: selectedQuizId },
        _count: { _all: true },
      })
    : [];
  const completedAttempts = attemptStatusGroups.find((item) => item.status === "COMPLETED")?._count._all ?? 0;
  const pendingManualGrades = canReviewSelectedQuiz
    ? await prisma.quizQuestionAttempt.count({
        where: {
          quizSession: { quizId: selectedQuizId, status: "COMPLETED" },
          question: { type: { in: ["SHORT_ANSWER", "VIDEO_ANSWER"] } },
          submittedAt: { not: null },
          timedOut: false,
          gradedAt: null,
        },
      })
    : 0;
  const pendingIntegrityReviews = canReviewSelectedQuiz
    ? await prisma.quizProctoringSnapshot.count({
        where: {
          quizSession: { quizId: selectedQuizId, status: { not: "IN_PROGRESS" } },
          expiresAt: { gt: new Date() },
          hasFlags: true,
          reviewedAt: null,
        },
      })
    : 0;
  const safePage = Math.min(page, totalPages);
  const attemptIds = canReviewSelectedQuiz && selectedQuiz ? selectedQuiz.attempts.map(({ id }) => id) : [];
  const totalAttemptsAcrossQuizzes = quizzes.reduce((total, quiz) => total + (canViewResultsForOffering(quiz.courseOffering.id) ? quiz._count.attempts : 0), 0);
  const pageUrl = (nextPage: number) => {
    const params = new URLSearchParams();
    params.set("quiz", selectedQuizId);
    params.set("page", String(nextPage));
    if (search) params.set("q", search);
    if (statusFilter) params.set("status", statusFilter);
    return "/quizzes?" + params.toString();
  };
  const manualAnswers = attemptIds.length
    ? await prisma.quizQuestionAttempt.findMany({
        where: {
          quizSessionId: { in: attemptIds },
          quizSession: { status: "COMPLETED" },
          question: { type: { in: ["SHORT_ANSWER", "VIDEO_ANSWER"] } },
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
          videoStorageKey: true,
          videoFileName: true,
          videoUploadedAt: true,
          question: {
            select: { prompt: true, points: true, answerGuide: true, type: true },
          },
        },
        orderBy: { submittedAt: "desc" },
      })
    : [];
  const manualAnswersBySession = new Map<string, typeof manualAnswers>();
  for (const answer of manualAnswers) {
    const answers = manualAnswersBySession.get(answer.quizSessionId) ?? [];
    answers.push(answer);
    manualAnswersBySession.set(answer.quizSessionId, answers);
  }
  const proctoringSnapshots = attemptIds.length
    ? await prisma.quizProctoringSnapshot.findMany({
        where: {
          quizSessionId: { in: attemptIds },
          expiresAt: { gt: new Date() },
          quizSession: { status: { not: "IN_PROGRESS" } },
          OR: [
            { hasFlags: true },
            { analysisStatus: { in: ["PENDING", "FAILED"] } },
          ],
        },
        select: {
          id: true,
          quizSessionId: true,
          capturedAt: true,
          analysisStatus: true,
          flags: true,
          reviewedAt: true,
          reviewOutcome: true,
          reviewNote: true,
          reviewedBy: {
            select: { firstName: true, lastName: true },
          },
        },
        orderBy: { capturedAt: "desc" },
        take: 1000,
      })
    : [];
  const snapshotsBySession = new Map<string, typeof proctoringSnapshots>();
  for (const snapshot of proctoringSnapshots) {
    const snapshots = snapshotsBySession.get(snapshot.quizSessionId) ?? [];
    snapshots.push(snapshot);
    snapshotsBySession.set(snapshot.quizSessionId, snapshots);
  }
  const webcamUnavailableEvents = attemptIds.length
    ? await prisma.quizEvent.findMany({
        where: {
          quizSessionId: { in: attemptIds },
          eventType: "WEBCAM_UNAVAILABLE",
        },
        select: { id: true, quizSessionId: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 1000,
      })
    : [];
  const webcamUnavailableBySession = new Map<string, typeof webcamUnavailableEvents>();
  for (const event of webcamUnavailableEvents) {
    const events = webcamUnavailableBySession.get(event.quizSessionId) ?? [];
    events.push(event);
    webcamUnavailableBySession.set(event.quizSessionId, events);
  }
  const integrityEvents = attemptIds.length
    ? await prisma.quizEvent.findMany({
        where: {
          quizSessionId: { in: attemptIds },
          eventType: { in: [...INTEGRITY_EVENT_TYPES] },
        },
        select: { quizSessionId: true, eventType: true, details: true },
        take: 5000,
      })
    : [];
  const integrityBySession = new Map<
    string,
    ReturnType<typeof summarizeIntegrity> & { ipAddress: string | null }
  >();
  for (const attemptId of attemptIds) {
    const events = integrityEvents.filter((event) => event.quizSessionId === attemptId);
    if (!events.length) continue;
    const started = events.find((event) => event.eventType === "MONITOR_STARTED");
    const startedDetails =
      started?.details && typeof started.details === "object" && !Array.isArray(started.details)
        ? (started.details as { ipAddress?: unknown })
        : null;
    const flaggedSnapshots = (snapshotsBySession.get(attemptId) ?? []).filter((snapshot) => {
      const flags = readProctoringFlags(snapshot.flags);
      return flags ? Object.values(flags).some(Boolean) : false;
    }).length;
    integrityBySession.set(attemptId, {
      ...summarizeIntegrity({
        eventTypes: events.map((event) => event.eventType),
        flaggedSnapshots,
      }),
      ipAddress:
        typeof startedDetails?.ipAddress === "string" ? startedDetails.ipAddress : null,
    });
  }
  return (
    <main className="workspace-page mx-auto min-h-screen max-w-6xl px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
      <WorkspaceHeader subtitle="Quiz management" />
      <div className="mt-7 grid gap-6">
        <details className="group rounded-xl border border-[color:var(--line)] bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
            <span>
              <span className="block text-sm font-semibold">Create a quiz</span>
              <span className="mt-0.5 block text-xs text-[color:var(--muted)]">
                Build a timed quiz by hand or draft one with AI.
              </span>
            </span>
            <span className="shrink-0 rounded-lg border border-[color:var(--line-strong)] px-3 py-1.5 text-sm font-semibold text-[#006b3f] group-open:hidden">
              New quiz
            </span>
            <span className="hidden shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold text-[color:var(--muted)] group-open:inline">
              Close
            </span>
          </summary>
          <div className="border-t border-[color:var(--line)] p-3 sm:p-4">
            <CreateQuizForm offerings={offerings} materials={materials} />
          </div>
        </details>
        <section>
          <div className="mb-4">
            <h1 className="text-xl font-semibold">Quizzes and results</h1>
            <p className="mt-1 text-sm text-slate-500">
              Answers are timed, submitted in sequence, and scored on the
              server. The correct options remain private.
            </p>
          </div>
          <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              { label: "Total quizzes", value: quizzes.length, note: "Across assigned courses" },
              { label: "Published", value: quizzes.filter((quiz) => quiz.status === "PUBLISHED").length, note: "Visible to eligible students" },
              { label: "Drafts", value: quizzes.filter((quiz) => quiz.status === "DRAFT").length, note: "Staff only" },
              { label: "Student attempts", value: totalAttemptsAcrossQuizzes, note: "All recorded attempts you can review" },
            ].map((stat) => (
              <div key={stat.label} className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                <p className="text-xs font-medium text-slate-500">{stat.label}</p>
                <p className="mt-1 text-2xl font-semibold text-slate-900">{stat.value}</p>
                <p className="mt-1 text-xs text-slate-500">{stat.note}</p>
              </div>
            ))}
          </div>
          {quizzes.length ? (
            <div className="grid items-start gap-4 xl:grid-cols-2">
              {quizzes.map((quiz) => (
                <article
                  key={quiz.id}
                  className={`rounded-xl border bg-white p-5 sm:p-6 ${selectedQuizId === quiz.id ? "border-emerald-300 ring-1 ring-emerald-100 xl:col-span-2" : "border-slate-200"}`}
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
                        {quiz.webcamProctoringEnabled ? " · optional webcam snapshots" : ""}
                        {quiz.availableFrom
                          ? ` · Opens ${formatDate(quiz.availableFrom)} (GMT)`
                          : ""}
                        {quiz.availableUntil
                          ? ` · Closes ${formatDate(quiz.availableUntil)} (GMT)`
                          : ""}
                      </p>
                    </div>
                    <p className="text-xs text-slate-500">
                      {quiz._count.attempts} attempt
                      {quiz._count.attempts === 1 ? "" : "s"}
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

                  {canViewResultsForOffering(quiz.courseOffering.id) && quiz._count.attempts > 0 ? (
                    <details open={selectedQuizId === quiz.id} className="mt-5 border-t border-slate-100 pt-4">
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-3 text-sm font-semibold text-slate-800 [&::-webkit-details-marker]:hidden">
                        <span>Student attempts</span>
                        <span className="text-xs font-medium text-slate-500">{quiz._count.attempts.toLocaleString()} recorded · Select to review</span>
                      </summary>
                      <div className="mt-3 space-y-3">
                        {selectedQuizId !== quiz.id ? (
                          <Link href={`/quizzes?quiz=${quiz.id}&page=1`} className="inline-flex rounded-lg bg-[#006b3f] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#005531]">Review all attempts</Link>
                        ) : (
                          <>
                            <form action="/quizzes" method="get" className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_190px_auto]">
                              <input type="hidden" name="quiz" value={quiz.id} />
                              <input name="q" defaultValue={search} placeholder="Search student name or index number" className="rounded-lg border border-slate-300 px-3 py-2.5 text-sm" />
                              <select name="status" defaultValue={statusFilter} className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm">
                                <option value="">All statuses</option><option value="IN_PROGRESS">In progress</option><option value="COMPLETED">Completed</option><option value="TIMED_OUT">Timed out</option><option value="ABANDONED">Abandoned</option>
                              </select>
                              <button type="submit" className="rounded-lg bg-[#006b3f] px-4 py-2.5 text-sm font-semibold text-white">Apply filters</button>
                            </form>
                            <p className="text-xs text-slate-500">Showing {totalMatchingAttempts ? (safePage - 1) * PAGE_SIZE + 1 : 0}–{Math.min(safePage * PAGE_SIZE, totalMatchingAttempts)} of {totalMatchingAttempts.toLocaleString()} matching attempts</p>
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <p className="text-xs text-slate-500">Export the complete result list for this quiz, including attempts outside the current page.</p>
                              <a href={"/api/quizzes/" + quiz.id + "/results/export"} className="inline-flex items-center rounded-lg border border-emerald-700 px-3 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50">
                                Export all results (CSV)
                              </a>
                            </div>
                            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                              {[
                                { label: "All attempts", value: quiz._count.attempts },
                                { label: "Completed", value: completedAttempts },
                                { label: "Answers to grade", value: pendingManualGrades },
                                { label: "Integrity reviews", value: pendingIntegrityReviews },
                              ].map((item) => (
                                <div key={item.label} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                                  <p className="text-xs text-slate-500">{item.label}</p>
                                  <p className="mt-1 text-xl font-semibold text-slate-900">{item.value.toLocaleString()}</p>
                                </div>
                              ))}
                            </div>
                          </>
                        )}
                        {quiz.attempts.map((attempt) => (
                          <details key={attempt.id} className="rounded-lg border border-slate-200 p-3">
                            <summary className="flex cursor-pointer list-none flex-col justify-between gap-2 rounded-lg bg-slate-50 px-3 py-3 sm:flex-row sm:items-center [&::-webkit-details-marker]:hidden">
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
                                      ? ` · ${attempt.result.manualReviewCount} written/video answer(s) to grade`
                                      : ""}
                                  </p>
                                ) : null}
                              </div>
                            </summary>
                            {manualAnswersBySession.get(attempt.id)?.map((answer) => {
                              const videoResponse =
                                typeof answer.response === "object" &&
                                answer.response !== null &&
                                "kind" in answer.response &&
                                answer.response.kind === "video";
                              if (videoResponse) {
                                const videoAvailable =
                                  answer.videoStorageKey &&
                                  answer.videoFileName &&
                                  answer.videoUploadedAt;
                                return (
                                  <div key={answer.id}>
                                    {videoAvailable ? (
                                      <video
                                        controls
                                        preload="metadata"
                                        src={`/api/quizzes/attempt/${attempt.id}/video/${answer.id}`}
                                        className="mb-2 aspect-video w-full max-w-xl rounded-lg bg-black"
                                      >
                                        Your browser cannot play this video.
                                      </video>
                                    ) : (
                                      <p className="mb-2 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
                                        This video answer is no longer available.
                                      </p>
                                    )}
                                    {videoAvailable || answer.gradedAt ? (
                                      <GradeShortAnswerForm
                                        quizSessionId={attempt.id}
                                        questionId={answer.questionId}
                                        prompt={answer.question.prompt}
                                        answer="Video response submitted."
                                        answerType="video"
                                        points={answer.question.points}
                                        answerGuide={answer.question.answerGuide}
                                        currentScore={answer.pointsAwarded}
                                        currentFeedback={answer.manualFeedback ?? ""}
                                        isGraded={Boolean(answer.gradedAt)}
                                      />
                                    ) : null}
                                  </div>
                                );
                              }
                              return typeof answer.response === "string" &&
                                answer.response.trim() ? (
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
                              ) : null;
                            })}
                            {integrityBySession.get(attempt.id) ? (
                              <section className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                                <h4 className="text-sm font-semibold text-slate-900">
                                  Integrity review:{" "}
                                  {TIER_LABELS[integrityBySession.get(attempt.id)!.tier]}
                                </h4>
                                <p className="mt-1 text-xs leading-5 text-slate-600">
                                  Advisory signals for human review. They never change
                                  grades automatically.
                                </p>
                                <ul className="mt-2 list-inside list-disc text-xs text-slate-700">
                                  {integrityBySession.get(attempt.id)!.reasons.map((reason) => (
                                    <li key={reason}>{reason}</li>
                                  ))}
                                  {integrityBySession.get(attempt.id)!.reasons.length === 0 ? (
                                    <li>No significant flags.</li>
                                  ) : null}
                                </ul>
                                {integrityBySession.get(attempt.id)!.ipAddress ? (
                                  <p className="mt-2 text-xs text-slate-500">
                                    Network address at start:{" "}
                                    {integrityBySession.get(attempt.id)!.ipAddress}
                                  </p>
                                ) : null}
                              </section>
                            ) : null}
                            {(snapshotsBySession.get(attempt.id)?.length ||
                              webcamUnavailableBySession.get(attempt.id)?.length) ? (
                              <section className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                                <h4 className="text-sm font-semibold text-amber-950">
                                  Webcam review signals
                                </h4>
                                <p className="mt-1 text-xs leading-5 text-amber-900">
                                  AI flags are advisory, not proof. Verify each signal
                                  yourself; webcam availability and these flags never
                                  change grades automatically. Snapshots are not
                                  available during an active attempt.
                                </p>
                                {snapshotsBySession.get(attempt.id)?.map((snapshot) => {
                                  const flags = readProctoringFlags(snapshot.flags);
                                  const flagLabels = [
                                    ["extraPerson", "Extra person"],
                                    ["secondDevice", "Second device"],
                                    ["cameraBlocked", "Camera blocked"],
                                    ["notInFrame", "No person in frame"],
                                  ] as const;
                                  const activeFlags = flags
                                    ? flagLabels
                                        .filter(([key]) => flags[key])
                                        .map(([, label]) => label)
                                    : [];
                                  return (
                                    <article
                                      key={snapshot.id}
                                      className="mt-3 rounded-lg border border-amber-200 bg-white p-3"
                                    >
                                      <div className="flex flex-col gap-3 sm:flex-row">
                                        <a
                                          href={`/api/quizzes/attempt/${attempt.id}/proctoring/${snapshot.id}`}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="block w-full max-w-48"
                                        >
                                          <Image
                                            src={`/api/quizzes/attempt/${attempt.id}/proctoring/${snapshot.id}`}
                                            alt={`Webcam snapshot captured ${formatDate(snapshot.capturedAt)}`}
                                            width={192}
                                            height={108}
                                            unoptimized
                                            className="aspect-video w-full rounded-md bg-slate-100 object-cover"
                                          />
                                        </a>
                                        <div className="text-sm">
                                          <p className="font-medium text-slate-800">
                                            {formatDate(snapshot.capturedAt)}
                                          </p>
                                          <p className="mt-1 text-xs text-slate-600">
                                            {snapshot.analysisStatus === "PENDING"
                                              ? "AI analysis pending"
                                              : snapshot.analysisStatus === "FAILED"
                                                ? "AI analysis unavailable"
                                                : activeFlags.length
                                                  ? `AI signal: ${activeFlags.join(", ")}`
                                                  : "No AI signals"}
                                          </p>
                                          {snapshot.reviewedAt ? (
                                            <p className="mt-1 text-xs text-slate-500">
                                              Reviewed
                                              {snapshot.reviewedBy
                                                ? ` by ${snapshot.reviewedBy.firstName} ${snapshot.reviewedBy.lastName}`
                                                : ""}
                                              {" · "}
                                              {snapshot.reviewOutcome?.replaceAll("_", " ")}
                                            </p>
                                          ) : null}
                                        </div>
                                      </div>
                                      <ProctoringSnapshotReviewForm
                                        sessionId={attempt.id}
                                        snapshotId={snapshot.id}
                                        outcome={snapshot.reviewOutcome}
                                        note={snapshot.reviewNote ?? ""}
                                      />
                                    </article>
                                  );
                                })}
                                {webcamUnavailableBySession.get(attempt.id)?.map((event) => (
                                  <p
                                    key={event.id}
                                    className="mt-3 rounded-lg bg-white p-3 text-sm text-slate-700"
                                  >
                                    Webcam unavailable. This event is not used to
                                    grade the attempt. · {formatDate(event.createdAt)}
                                  </p>
                                ))}
                              </section>
                            ) : null}
                          </details>
                        ))}
                        {selectedQuizId === quiz.id ? (
                          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                            <p className="text-xs text-slate-500">Page {safePage} of {totalPages} · 25 attempts per page</p>
                            <div className="flex gap-2">
                              <Link aria-disabled={safePage <= 1} className={`rounded-lg border px-3 py-2 text-sm ${safePage <= 1 ? "pointer-events-none border-slate-200 text-slate-300" : "border-slate-300 text-slate-700 hover:bg-slate-50"}`} href={pageUrl(Math.max(1, safePage - 1))}>Previous</Link>
                              <Link aria-disabled={safePage >= totalPages} className={`rounded-lg border px-3 py-2 text-sm ${safePage >= totalPages ? "pointer-events-none border-slate-200 text-slate-300" : "border-slate-300 text-slate-700 hover:bg-slate-50"}`} href={pageUrl(Math.min(totalPages, safePage + 1))}>Next</Link>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    </details>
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
          webcamProctoringEnabled: true,
          questions: { select: { id: true }, take: 30 },
          attempts: {
            where: { userId: userId },
            select: {
              id: true,
              status: true,
              startedAt: true,
              completedAt: true,
              webcamConsentGiven: true,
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
                        {quiz.webcamProctoringEnabled ? " · optional webcam snapshots" : ""}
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
                        Your written and video answers are awaiting lecturer review.
                      </p>
                      <p className="mt-1 text-sm text-amber-900">
                        Your score will be available after all written and video answers are graded.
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
                    quiz.webcamProctoringEnabled ? (
                      <StartQuizButton
                        quizId={quiz.id}
                        webcamProctoringEnabled
                        defaultWebcamConsent={latestAttempt.webcamConsentGiven}
                        hasActiveAttempt
                      />
                    ) : (
                      <Link
                        href={`/quizzes/attempt/${latestAttempt.id}`}
                        className="mt-4 inline-flex rounded-lg bg-[#006b3f] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#005531]"
                      >
                        Continue quiz
                      </Link>
                    )
                  ) : latestAttempt ? (
                    <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
                      Attempt used ({latestAttempt.status.replaceAll("_", " ").toLowerCase()}).
                      Retakes are not allowed.
                    </p>
                  ) : isAvailable ? (
                    <StartQuizButton
                      quizId={quiz.id}
                      webcamProctoringEnabled={quiz.webcamProctoringEnabled}
                    />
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
  return <PageSkeleton rows={5} />;
}

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("en-GH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Accra",
  }).format(date);
}
