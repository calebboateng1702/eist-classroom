import {
  CalendarDays,
  ClipboardList,
  ExternalLink,
  FileText,
  Megaphone,
  MessagesSquare,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { WorkspaceHeader } from "@/app/workspace-header";

type CourseDetailsProps = {
  params: Promise<{ offeringId: string }>;
};

export default function CourseDetailsPage({ params }: CourseDetailsProps) {
  return (
    <Suspense fallback={<CourseDetailsLoading />}>
      <CourseDetailsContent params={params} />
    </Suspense>
  );
}

async function CourseDetailsContent({ params }: CourseDetailsProps) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const { offeringId } = await params;
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      offeringId,
    )
  ) {
    notFound();
  }

  const viewAll = user.permissions.includes("courses.manage");
  const isStudent =
    user.roles.includes("STUDENT") &&
    user.permissions.includes("courses.view.enrolled") &&
    !viewAll;
  let enrollmentPairs: Array<{ classId: string; academicYearId: string }> = [];
  if (isStudent) {
    const student = await prisma.student.findFirst({
      where: {
        userId: user.id,
        user: { status: "ACTIVE", userRoles: { some: { role: { name: "STUDENT" } } } },
      },
      select: {
        enrollments: {
          where: { isActive: true },
          select: { classId: true, academicYearId: true },
        },
      },
    });
    enrollmentPairs = student?.enrollments ?? [];
    if (!enrollmentPairs.length) {
      notFound();
    }
  }

  const offering = await prisma.courseOffering.findFirst({
    where: {
      id: offeringId,
      course: { isActive: true },
      academicClass: { isActive: true },
      ...(viewAll
        ? {}
        : isStudent
          ? {
              OR: enrollmentPairs.map(({ classId, academicYearId }) => ({
                classId,
                academicYearId,
              })),
            }
          : user.permissions.includes("courses.view.assigned")
            ? { staff: { some: { userId: user.id } } }
            : { id: "__no_access__" }),
    },
    select: {
      id: true,
      course: {
        select: {
          code: true,
          title: true,
          description: true,
          creditHours: true,
          programme: { select: { code: true, name: true } },
        },
      },
      academicClass: { select: { code: true, name: true, level: true } },
      academicYear: { select: { code: true, name: true, isCurrent: true } },
      semester: {
        select: { name: true, number: true, startsAt: true, endsAt: true },
      },
      staff: {
        select: {
          user: {
            select: { firstName: true, lastName: true, email: true },
          },
        },
      },
    },
  });
  if (!offering) {
    notFound();
  }

  const student = isStudent
    ? await prisma.student.findUnique({
        where: { userId: user.id },
        select: { id: true },
      })
    : null;
  const canManage =
    user.permissions.includes("assignments.manage") ||
    user.permissions.includes("assignments.manage.assigned");
  const canManageQuizzes =
    user.permissions.includes("quizzes.manage") ||
    user.permissions.includes("quizzes.manage.assigned");

  const [
    assignments,
    quizzes,
    materials,
    announcements,
    sessions,
    studentSubmissions,
  ] =
    await Promise.all([
      prisma.assignment.findMany({
        where: {
          courseOfferingId: offering.id,
          ...(canManage ? {} : { publishedAt: { not: null } }),
        },
        select: {
          id: true,
          title: true,
          instructions: true,
          dueAt: true,
          maxScore: true,
          publishedAt: true,
        },
        orderBy: [{ dueAt: "asc" }, { createdAt: "desc" }],
        take: 30,
      }),
      prisma.quiz.findMany({
        where: {
          courseOfferingId: offering.id,
          ...(canManageQuizzes ? {} : { status: "PUBLISHED" }),
        },
        select: {
          id: true,
          title: true,
          instructions: true,
          status: true,
          availableFrom: true,
          availableUntil: true,
          _count: { select: { questions: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 30,
      }),
      prisma.learningMaterial.findMany({
        where: { courseOfferingId: offering.id },
        select: {
          id: true,
          title: true,
          description: true,
          externalUrl: true,
          fileUrl: true,
          fileName: true,
          createdAt: true,
          uploadedBy: { select: { firstName: true, lastName: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 30,
      }),
      prisma.announcement.findMany({
        where: {
          courseOfferingId: offering.id,
          ...(canManage ||
          user.permissions.includes("announcements.manage.assigned")
            ? {}
            : { status: "PUBLISHED" }),
        },
        select: {
          id: true,
          title: true,
          content: true,
          status: true,
          publishedAt: true,
        },
        orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
        take: 20,
      }),
      prisma.attendanceSession.findMany({
        where: { courseOfferingId: offering.id },
        select: {
          id: true,
          title: true,
          startsAt: true,
          endsAt: true,
          isOpen: true,
          records: student
            ? {
                where: { studentId: student.id },
                select: { status: true },
                take: 1,
              }
            : false,
        },
        orderBy: { startsAt: "desc" },
        take: 20,
      }),
      student
        ? prisma.assignmentSubmission.findMany({
            where: {
              studentId: student.id,
              assignment: { courseOfferingId: offering.id },
            },
            select: {
              assignmentId: true,
              status: true,
              submittedAt: true,
              feedback: {
                select: { score: true },
                orderBy: { createdAt: "desc" },
                take: 1,
              },
            },
          })
        : Promise.resolve([]),
    ]);
  const studentSubmissionsByAssignment = new Map(
    studentSubmissions.map((submission) => [submission.assignmentId, submission]),
  );

  return (
    <main className="workspace-page">
      <div className="mx-auto max-w-[100rem]">
        <WorkspaceHeader subtitle="Course details" />

        <header className="mt-6 rounded-2xl bg-[#0e2a1c] p-6 text-white shadow-sm sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-emerald-200">
                {offering.course.code} · Course workspace
              </p>
              <h1 className="mt-2 text-2xl font-bold leading-tight sm:text-3xl">
                {offering.course.title}
              </h1>
              <p className="mt-3 text-sm text-emerald-50/90">
                {offering.academicClass.code} — {offering.academicClass.name}
                {" · "}
                {offering.academicYear.code}, {offering.semester.name}
              </p>
              <div className="mt-4 flex flex-wrap gap-2 text-xs">
                <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1.5">
                  {offering.course.creditHours} credit hours
                </span>
                <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1.5">
                  {offering.semester.startsAt.toLocaleDateString("en-GH", {
                    dateStyle: "medium",
                    timeZone: "Africa/Accra",
                  })}
                  {" – "}
                  {offering.semester.endsAt.toLocaleDateString("en-GH", {
                    dateStyle: "medium",
                    timeZone: "Africa/Accra",
                  })}
                </span>
                {offering.academicYear.isCurrent ? (
                  <span className="rounded-full bg-emerald-300/20 px-3 py-1.5 text-emerald-100">
                    Current academic year
                  </span>
                ) : null}
              </div>
            </div>
            <Link
              href="/courses"
              className="inline-flex shrink-0 items-center rounded-lg border border-white/25 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/10"
            >
              Back to courses
            </Link>
          </div>
          <nav aria-label="Course sections" className="mt-7 flex flex-wrap gap-2 border-t border-white/15 pt-4 text-xs font-semibold">
            {[
              ["Assignments", "#assignments"],
              ["Quizzes", "#quizzes"],
              ["Materials", "#materials"],
              ["Announcements", "#announcements"],
              ["Attendance", "#attendance"],
              ["Forum", "#forum"],
            ].map(([label, href]) => (
              <a key={href} href={href} className="rounded-md bg-white/10 px-3 py-2 text-white transition hover:bg-white/20">
                {label}
              </a>
            ))}
          </nav>
        </header>

        <section aria-label="Course activity overview" className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <CourseActivityMetric label="Assignments" value={assignments.length} detail="Published tasks" />
          <CourseActivityMetric label="Quizzes" value={quizzes.length} detail="Available assessments" />
          <CourseActivityMetric label="Learning materials" value={materials.length} detail="Shared resources" />
          <CourseActivityMetric label="Attendance sessions" value={sessions.length} detail="Class sessions" />
        </section>

      <div className="mt-5 grid items-start gap-4 lg:grid-cols-2">
        {offering.course.description ? (
          <section className="self-start rounded-xl border border-[var(--line)] bg-white p-5">
            <h2 className="font-semibold text-[var(--ink)]">About this course</h2>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[var(--muted)]">
              {offering.course.description}
            </p>
            {offering.course.programme ? (
              <p className="mt-3 text-xs text-[var(--muted)]">
                Programme: {offering.course.programme.code} —{" "}
                {offering.course.programme.name}
              </p>
            ) : null}
          </section>
        ) : null}

      <section className={`self-start rounded-xl border border-[var(--line)] bg-white p-5 ${offering.course.description ? "" : "lg:col-span-2"}`}>
        <h2 className="font-semibold text-[var(--ink)]">Teaching team</h2>
        {offering.staff.length ? (
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {offering.staff.map(({ user: teacher }) => (
              <li
                key={teacher.email}
                className="rounded-lg bg-[#f7f9f7] px-4 py-3"
              >
                <p className="text-sm font-semibold">
                  {teacher.firstName} {teacher.lastName}
                </p>
                <a
                  href={`mailto:${teacher.email}`}
                  className="mt-1 text-xs text-blue-800 hover:underline"
                >
                  {teacher.email}
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-slate-500">
            No staff members are assigned to this offering yet.
          </p>
        )}
      </section>
      </div>

      <div className="mt-6 grid items-start gap-5 lg:grid-cols-2">
        <ActivitySection id="assignments"
          icon={ClipboardList}
          title="Assignments"
          href="/assignments"
          emptyText="No published assignments are available."
          limitReached={assignments.length === 30}
          hasItems={assignments.length > 0}
        >
          {assignments.map((assignment) => {
            const submission = studentSubmissionsByAssignment.get(assignment.id);
            const score = submission?.feedback[0]?.score;
            return (
              <li key={assignment.id} className="py-3 first:pt-0 last:pb-0">
                <p className="text-sm font-semibold">{assignment.title}</p>
                {assignment.instructions ? (
                  <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-sm leading-5 text-slate-600">
                    {assignment.instructions}
                  </p>
                ) : null}
                <p className="mt-2 text-xs text-slate-500">
                  {assignment.dueAt
                    ? `Due ${formatDate(assignment.dueAt)}`
                    : "No due date"}
                  {" · "}
                  {assignment.maxScore} points
                  {submission
                    ? ` · ${submission.status.replaceAll("_", " ")}${
                        score !== null && score !== undefined
                          ? ` · ${score}/${assignment.maxScore}`
                          : ""
                      }`
                    : student
                      ? " · Not submitted"
                      : ""}
                </p>
              </li>
            );
          })}
        </ActivitySection>

        <ActivitySection id="quizzes"
          icon={ClipboardList}
          title="Quizzes"
          href="/quizzes"
          emptyText="No published quizzes are available."
          limitReached={quizzes.length === 30}
          hasItems={quizzes.length > 0}
        >
          {quizzes.map((quiz) => (
            <li key={quiz.id} className="py-3 first:pt-0 last:pb-0">
              <p className="text-sm font-semibold">{quiz.title}</p>
              {quiz.instructions ? (
                <p className="mt-1 line-clamp-2 text-sm leading-5 text-slate-600">
                  {quiz.instructions}
                </p>
              ) : null}
              <p className="mt-2 text-xs text-slate-500">
                {quiz._count.questions} questions
                {quiz.availableFrom
                  ? ` · Available from ${formatDate(quiz.availableFrom)}`
                  : ""}
                {quiz.availableUntil
                  ? ` · Until ${formatDate(quiz.availableUntil)}`
                  : ""}
                {quiz.status !== "PUBLISHED"
                  ? ` · ${quiz.status.toLowerCase()}`
                  : ""}
              </p>
            </li>
          ))}
        </ActivitySection>

        <ActivitySection id="materials"
          icon={FileText}
          title="Learning materials"
          href="/materials"
          emptyText="No learning materials have been published."
          limitReached={materials.length === 30}
          hasItems={materials.length > 0}
        >
          {materials.map((material) => (
            <li key={material.id} className="py-3 first:pt-0 last:pb-0">
              <p className="text-sm font-semibold">{material.title}</p>
              {material.description ? (
                <p className="mt-1 whitespace-pre-wrap text-sm leading-5 text-slate-600">
                  {material.description}
                </p>
              ) : null}
              <p className="mt-2 text-xs text-slate-500">
                Shared by {material.uploadedBy.firstName}{" "}
                {material.uploadedBy.lastName} · {formatDate(material.createdAt)}
              </p>
              {isSafeExternalUrl(material.externalUrl) ? (
                <a
                  href={material.externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-deep)] hover:underline"
                >
                  Open resource <ExternalLink size={13} aria-hidden="true" />
                </a>
              ) : material.fileUrl ? (
                <a
                  href={`/api/private-documents/material/${material.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-deep)] hover:underline"
                >
                  {material.fileName ? "Open " + material.fileName : "Open uploaded resource"}
                  <ExternalLink size={13} aria-hidden="true" />
                </a>
              ) : (
                <p className="mt-2 text-xs text-amber-700">
                  No resource file or external link has been attached.
                </p>
              )}
            </li>
          ))}
        </ActivitySection>

        <ActivitySection id="announcements"
          icon={Megaphone}
          title="Announcements"
          href="/announcements"
          emptyText="No announcements are available."
          limitReached={announcements.length === 20}
          hasItems={announcements.length > 0}
        >
          {announcements.map((announcement) => (
            <li key={announcement.id} className="py-3 first:pt-0 last:pb-0">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">{announcement.title}</p>
                {announcement.status !== "PUBLISHED" ? (
                  <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800">
                    Draft
                  </span>
                ) : null}
              </div>
              <p className="mt-1 line-clamp-4 whitespace-pre-wrap text-sm leading-5 text-slate-600">
                {announcement.content}
              </p>
              {announcement.publishedAt ? (
                <p className="mt-2 text-xs text-slate-500">
                  Published {formatDate(announcement.publishedAt)}
                </p>
              ) : null}
            </li>
          ))}
        </ActivitySection>

        <ActivitySection id="attendance"
          icon={CalendarDays}
          title="Attendance sessions"
          href="/attendance"
          emptyText="No attendance sessions are available."
          limitReached={sessions.length === 20}
          hasItems={sessions.length > 0}
        >
          {sessions.map((session) => (
            <li key={session.id} className="py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">{session.title}</p>
                {session.isOpen ? (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-800">
                    Open
                  </span>
                ) : null}
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {formatDate(session.startsAt)} – {formatDate(session.endsAt)}{" "}
                (Ghana time)
                {session.records?.[0]
                  ? ` · ${session.records[0].status.replaceAll("_", " ")}`
                  : student
                    ? " · Not marked"
                    : ""}
              </p>
            </li>
          ))}
        </ActivitySection>

        <ActivitySection id="forum"
          icon={MessagesSquare}
          title="Course forum"
          href={`/courses/${offering.id}/forum`}
          emptyText="Join course discussions and live chat with your classmates."
          limitReached={false}
          hasItems={false}
        >
          {null}
        </ActivitySection>
      </div>
      </div>
    </main>
  );
}

function CourseActivityMetric({
  label,
  value,
  detail,
}: {
  label: string;
  value: number;
  detail: string;
}) {
  return (
    <article className="rounded-xl border border-[var(--line)] bg-white p-4 shadow-[0_1px_2px_rgb(20_33_26/4%)]">
      <p className="text-xs font-medium text-[var(--muted)]">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-[var(--ink)]">{value}</p>
      <p className="mt-1 text-xs text-[var(--muted)]">{detail}</p>
    </article>
  );
}

function ActivitySection({
  icon: Icon,
  id,
  title,
  href,
  emptyText,
  limitReached,
  hasItems,
  children,
}: {
  id: string;
  icon: LucideIcon;
  title: string;
  href: string;
  emptyText: string;
  limitReached: boolean;
  hasItems: boolean;
  children: ReactNode;
}) {
  return (
    <section id={id} className="self-start min-w-0 rounded-xl border border-[var(--line)] bg-white p-5 shadow-[0_1px_2px_rgb(20_33_26/4%)]">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon size={18} className="text-[var(--brand)]" aria-hidden="true" />
          {title}
        </h2>
        <Link href={href} className="text-xs font-semibold text-[var(--brand-deep)] hover:underline">
          Open
        </Link>
      </div>
      {hasItems ? (
        <ul className="mt-4 divide-y divide-[var(--line)]">{children}</ul>
      ) : (
        <p className="mt-3 text-sm text-slate-500">{emptyText}</p>
      )}
      {limitReached ? (
        <p className="mt-2 text-xs text-slate-500">Showing the most recent items.</p>
      ) : null}
    </section>
  );
}

function isSafeExternalUrl(value: string | null): value is string {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("en-GH", {
    dateStyle: "medium",
    timeZone: "Africa/Accra",
  }).format(value);
}

function CourseDetailsLoading() {
  return (
    <main className="workspace-page mx-auto max-w-[100rem] px-5 py-10" aria-busy="true">
      <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
      <div className="mt-8 h-40 animate-pulse rounded-2xl bg-slate-100" />
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <div className="h-56 animate-pulse rounded-xl bg-slate-100" />
        <div className="h-56 animate-pulse rounded-xl bg-slate-100" />
      </div>
    </main>
  );
}
