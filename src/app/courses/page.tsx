import {
  BookOpen,
  CalendarDays,
  ClipboardList,
  FileText,
  MessagesSquare,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { WorkspaceHeader as WorkspaceNavigationHeader } from "@/app/workspace-header";
import { PageSkeleton } from "@/components/ui/workspace-skeleton";

export default function CoursesPage() {
  return (
    <Suspense fallback={<CoursesLoading />}>
      <CoursesContent />
    </Suspense>
  );
}

async function CoursesContent() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const viewAll = user.permissions.includes("courses.manage");
  if (
    !viewAll &&
    !user.permissions.includes("courses.view.assigned") &&
    !user.permissions.includes("courses.view.enrolled")
  ) {
    return (
      <main className="mx-auto max-w-xl px-5 py-20">
        <h1 className="text-xl font-semibold">Courses unavailable</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Your account does not have course access. Ask an administrator if you
          need this feature.
        </p>
        <BackLink />
      </main>
    );
  }

  if (!viewAll && user.permissions.includes("courses.view.enrolled")) {
    return <StudentCourses userId={user.id} />;
  }
  return <StaffCourses userId={user.id} viewAll={viewAll} />;
}

async function StaffCourses({
  userId,
  viewAll,
}: {
  userId: string;
  viewAll: boolean;
}) {
  const offerings = await prisma.courseOffering.findMany({
    where: {
      course: { isActive: true },
      academicClass: { isActive: true },
      ...(viewAll ? {} : { staff: { some: { userId } } }),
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
      semester: { select: { name: true, number: true } },
      staff: {
        select: {
          user: { select: { id: true, firstName: true, lastName: true } },
        },
      },
      _count: {
        select: {
          attendanceSessions: true,
          assignments: { where: { publishedAt: { not: null } } },
          materials: true,
          quizzes: { where: { status: "PUBLISHED" } },
        },
      },
    },
    orderBy: [
      { academicYear: { startsAt: "desc" } },
      { semester: { number: "desc" } },
      { course: { code: "asc" } },
    ],
    take: 200,
  });

  const totals = offerings.reduce(
    (summary, offering) => ({
      sessions: summary.sessions + offering._count.attendanceSessions,
      assignments: summary.assignments + offering._count.assignments,
      materials: summary.materials + offering._count.materials,
      quizzes: summary.quizzes + offering._count.quizzes,
    }),
    { sessions: 0, assignments: 0, materials: 0, quizzes: 0 },
  );

  return (
    <main className="workspace-page mx-auto max-w-[100rem]">
      <WorkspaceHeader subtitle={viewAll ? "Course catalogue" : "Your teaching"} />
      <section className="border-b border-[var(--line)] pb-6">
        <p className="text-sm font-semibold text-[var(--brand)]">
          {viewAll ? "Academic workspace" : "Lecturer workspace"}
        </p>
        <h1 className="mt-1 text-2xl font-bold text-[var(--ink)] sm:text-3xl">
          {viewAll ? "Course catalogue" : "Your assigned courses"}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
          {viewAll
            ? "Review active course offerings, teaching assignments and learning activities across the department."
            : "Manage your teaching spaces, class activities, learning resources and student engagement from one place."}
        </p>
      </section>

      <section aria-label="Teaching overview" className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <CourseOverviewMetric icon={BookOpen} label="Assigned courses" value={offerings.length} />
        <CourseOverviewMetric icon={CalendarDays} label="Attendance sessions" value={totals.sessions} />
        <CourseOverviewMetric icon={ClipboardList} label="Published assignments" value={totals.assignments} />
        <CourseOverviewMetric icon={FileText} label="Learning resources" value={totals.materials} />
      </section>

      <section className="mt-8">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[var(--ink)]">
              {viewAll ? "Active course offerings" : "Your course spaces"}
            </h2>
            <p className="mt-1 text-sm text-[var(--muted)]">
              {viewAll
                ? "Courses grouped by class and academic period."
                : "Select a course to open its teaching workspace and activities."}
            </p>
          </div>
          <span className="rounded-full bg-[var(--brand-tint)] px-3 py-1 text-xs font-semibold text-[var(--brand-deep)]">
            {offerings.length} {offerings.length === 1 ? "course" : "courses"}
          </span>
        </div>

        {offerings.length ? (
          <div className={`grid gap-4 ${offerings.length > 1 ? "xl:grid-cols-2" : ""}`}>
            {offerings.map((offering) => (
              <article
                key={offering.id}
                className="min-w-0 self-start rounded-xl border border-[var(--line)] bg-white p-5 shadow-[0_1px_2px_rgb(20_33_26/4%)] sm:p-6"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <span className="inline-flex rounded-md bg-[var(--brand-tint)] px-2.5 py-1 text-xs font-bold text-[var(--brand-deep)]">
                      {offering.course.code}
                    </span>
                    <Link
                      href={`/courses/${offering.id}`}
                      className="mt-3 block text-lg font-semibold text-[var(--ink)] transition hover:text-[var(--brand)]"
                    >
                      {offering.course.title}
                    </Link>
                    <p className="mt-1 text-sm text-[var(--muted)]">
                      {offering.academicClass.code} — {offering.academicClass.name}
                      {" · "}
                      {offering.academicYear.code}, {offering.semester.name}
                    </p>
                  </div>
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-tint)] text-[var(--brand)]">
                    <BookOpen size={21} aria-hidden="true" />
                  </span>
                </div>

                <div className="mt-4 flex flex-wrap gap-2 text-xs">
                  <span className="rounded-full bg-[#f1f4f2] px-3 py-1.5 text-[var(--muted)]">
                    {offering.course.creditHours} credit hours
                  </span>
                  {offering.course.programme ? (
                    <span className="rounded-full bg-[#f1f4f2] px-3 py-1.5 text-[var(--muted)]">
                      {offering.course.programme.code}
                    </span>
                  ) : null}
                  {offering.academicYear.isCurrent ? (
                    <span className="rounded-full bg-[var(--brand-tint)] px-3 py-1.5 font-medium text-[var(--brand-deep)]">
                      Current academic year
                    </span>
                  ) : null}
                </div>

                {offering.course.description ? (
                  <p className="mt-4 line-clamp-2 text-sm leading-6 text-[var(--muted)]">
                    {offering.course.description}
                  </p>
                ) : null}

                <div className="mt-5 rounded-lg bg-[#f7f9f7] px-4 py-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Teaching team</p>
                  <p className="mt-1 text-sm font-medium text-[var(--ink)]">
                    {offering.staff.length
                      ? offering.staff.map(({ user: staff }) => `${staff.firstName} ${staff.lastName}`).join(", ")
                      : "No staff assigned"}
                  </p>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[var(--line)] pt-4 sm:grid-cols-4">
                  <CourseMetric icon={CalendarDays} label="Attendance" value={offering._count.attendanceSessions} />
                  <CourseMetric icon={ClipboardList} label="Assignments" value={offering._count.assignments} />
                  <CourseMetric icon={FileText} label="Resources" value={offering._count.materials} />
                  <CourseMetric icon={BookOpen} label="Quizzes" value={offering._count.quizzes} />
                </div>

                <div className="mt-5 flex flex-wrap gap-2 border-t border-[var(--line)] pt-4">
                  <Link href={`/courses/${offering.id}`} className="inline-flex items-center rounded-lg bg-[var(--brand)] px-3.5 py-2 text-xs font-semibold text-white transition hover:opacity-90">
                    Open course workspace
                  </Link>
                  <Link href="/attendance" className="inline-flex items-center rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-semibold text-[var(--brand-deep)] hover:bg-[var(--brand-tint)]">
                    Attendance
                  </Link>
                  <Link href="/assignments" className="inline-flex items-center rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-semibold text-[var(--brand-deep)] hover:bg-[var(--brand-tint)]">
                    Assignments
                  </Link>
                  <Link href="/quizzes" className="inline-flex items-center rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-semibold text-[var(--brand-deep)] hover:bg-[var(--brand-tint)]">
                    Quizzes
                  </Link>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState>
            {viewAll
              ? "No active course offerings are available."
              : "You do not have any active assigned course offerings yet."}
          </EmptyState>
        )}
        {offerings.length === 200 ? (
          <p className="mt-2 text-xs text-[var(--muted)]">
            Showing the first 200 course offerings.
          </p>
        ) : null}
      </section>
    </main>
  );
}

async function StudentCourses({ userId }: { userId: string }) {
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
      <>
        <WorkspaceHeader subtitle="My courses" />
        <main className="workspace-page">
          <div className="mx-auto max-w-[100rem]">
            <EmptyState>
              Your account does not have an active student profile. Contact your
              administrator.
            </EmptyState>
          </div>
        </main>
      </>
    );
  }

  const enrollments = await prisma.classEnrollment.findMany({
    where: { studentId: student.id, isActive: true },
    select: { classId: true, academicYearId: true },
  });
  const offerings = enrollments.length
    ? await prisma.courseOffering.findMany({
        where: {
          OR: enrollments.map(({ classId, academicYearId }) => ({
            classId,
            academicYearId,
          })),
          course: { isActive: true },
          academicClass: { isActive: true },
        },
        select: {
          id: true,
          course: {
            select: {
              code: true,
              title: true,
              description: true,
              creditHours: true,
              programme: { select: { code: true } },
            },
          },
          academicClass: { select: { code: true, name: true } },
          academicYear: { select: { code: true, isCurrent: true } },
          semester: { select: { name: true } },
          staff: {
            select: {
              user: { select: { firstName: true, lastName: true } },
            },
          },
          _count: {
            select: {
              attendanceSessions: true,
              assignments: { where: { publishedAt: { not: null } } },
              materials: true,
              quizzes: { where: { status: "PUBLISHED" } },
            },
          },
        },
        orderBy: [
          { academicYear: { startsAt: "desc" } },
          { course: { code: "asc" } },
        ],
        take: 200,
      })
    : [];

  const totals = offerings.reduce(
    (summary, offering) => ({
      assignments: summary.assignments + offering._count.assignments,
      materials: summary.materials + offering._count.materials,
      quizzes: summary.quizzes + offering._count.quizzes,
    }),
    { assignments: 0, materials: 0, quizzes: 0 },
  );

  return (
    <>
      <WorkspaceHeader subtitle={`My courses · ${student.studentNumber}`} />
      <main className="workspace-page">
        <div className="mx-auto max-w-[100rem]">
          <section className="border-b border-[var(--line)] pb-6">
            <p className="mb-2 text-sm font-semibold text-[var(--brand)]">Student workspace</p>
            <h1>Your enrolled courses</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
              Access your course spaces, assignments, learning resources and assessments for your active class and academic-year enrolments.
            </p>
            <p className="mt-2 text-xs text-[var(--muted)]">
              Student number: <span className="font-semibold text-[var(--ink)]">{student.studentNumber}</span>
            </p>
          </section>

          <section aria-label="Course overview" className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <CourseOverviewMetric icon={BookOpen} label="Enrolled courses" value={offerings.length} />
            <CourseOverviewMetric icon={ClipboardList} label="Published assignments" value={totals.assignments} />
            <CourseOverviewMetric icon={FileText} label="Learning resources" value={totals.materials} />
            <CourseOverviewMetric icon={CalendarDays} label="Published quizzes" value={totals.quizzes} />
          </section>

          <section className="mt-8">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-[var(--ink)]">Your course spaces</h2>
                <p className="mt-1 text-sm text-[var(--muted)]">
                  Select a course to view its activities and learning content.
                </p>
              </div>
              <span className="rounded-full bg-[var(--brand-tint)] px-3 py-1 text-xs font-semibold text-[var(--brand-deep)]">
                {offerings.length} {offerings.length === 1 ? "course" : "courses"}
              </span>
            </div>

            {offerings.length ? (
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,30rem),1fr))] gap-4">
                {offerings.map((offering) => (
                  <article
                    key={offering.id}
                    className="min-w-0 rounded-xl border border-[var(--line)] bg-white p-5 shadow-[0_1px_2px_rgb(20_33_26/4%)] sm:p-6"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <span className="inline-flex rounded-md bg-[var(--brand-tint)] px-2.5 py-1 text-xs font-bold tracking-wide text-[var(--brand-deep)]">
                          {offering.course.code}
                        </span>
                        <h3 className="mt-3 text-xl font-semibold leading-snug text-[var(--ink)]">
                          {offering.course.title}
                        </h3>
                      </div>
                      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-tint)] text-[var(--brand)]">
                        <BookOpen size={21} aria-hidden="true" />
                      </span>
                    </div>

                    <p className="mt-2 text-sm text-[var(--muted)]">
                      {offering.academicClass.code} — {offering.academicClass.name}
                      {" · "}
                      {offering.academicYear.code}, {offering.semester.name}
                    </p>

                    <div className="mt-4 flex flex-wrap gap-2 text-xs">
                      <span className="rounded-full bg-slate-100 px-3 py-1.5 text-slate-600">
                        {offering.course.creditHours} credit hours
                      </span>
                      {offering.course.programme ? (
                        <span className="rounded-full bg-slate-100 px-3 py-1.5 text-slate-600">
                          {offering.course.programme.code}
                        </span>
                      ) : null}
                      {offering.academicYear.isCurrent ? (
                        <span className="rounded-full bg-emerald-50 px-3 py-1.5 font-medium text-emerald-800">
                          Current academic year
                        </span>
                      ) : null}
                    </div>

                    {offering.course.description ? (
                      <p className="mt-4 max-w-3xl text-sm leading-6 text-[var(--muted)]">
                        {offering.course.description}
                      </p>
                    ) : null}

                    <div className="mt-5 rounded-lg bg-[#f7f9f7] px-4 py-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                        Teaching team
                      </p>
                      <p className="mt-1 text-sm font-medium text-[var(--ink)]">
                        {offering.staff.length
                          ? offering.staff
                              .map(({ user: staff }) => `${staff.firstName} ${staff.lastName}`)
                              .join(", ")
                          : "Not assigned yet"}
                      </p>
                    </div>

                    <div className="mt-5 grid grid-cols-2 gap-3 border-y border-[var(--line)] py-4 sm:grid-cols-4">
                      <CourseMetric icon={CalendarDays} label="Attendance" value={offering._count.attendanceSessions} />
                      <CourseMetric icon={ClipboardList} label="Assignments" value={offering._count.assignments} />
                      <CourseMetric icon={FileText} label="Resources" value={offering._count.materials} />
                      <CourseMetric icon={BookOpen} label="Quizzes" value={offering._count.quizzes} />
                    </div>

                    <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs font-semibold text-[var(--brand-deep)]">
                        <Link href="/assignments" className="hover:underline">Assignments</Link>
                        <Link href="/attendance" className="hover:underline">Attendance</Link>
                        <Link href="/materials" className="hover:underline">Materials</Link>
                        <Link href="/quizzes" className="hover:underline">Quizzes</Link>
                        <Link href={`/courses/${offering.id}/forum`} className="inline-flex items-center gap-1 hover:underline">
                          <MessagesSquare size={13} aria-hidden="true" />
                          Forum
                        </Link>
                      </div>
                      <Link
                        href={`/courses/${offering.id}`}
                        className="inline-flex w-fit items-center justify-center rounded-lg bg-[var(--brand)] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brand-deep)]"
                      >
                        Open course
                      </Link>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState>
                No active course offerings are available for your enrolments.
              </EmptyState>
            )}
          </section>
        </div>
      </main>
    </>
  );
}

function CourseOverviewMetric({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof BookOpen;
  label: string;
  value: number;
}) {
  return (
    <article className="flex items-center gap-3 rounded-xl border border-[var(--line)] bg-white p-4 shadow-[0_1px_2px_rgb(20_33_26/4%)]">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-tint)] text-[var(--brand)]">
        <Icon size={19} aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="text-xs text-[var(--muted)]">{label}</p>
        <p className="mt-0.5 text-xl font-bold tabular-nums text-[var(--ink)]">{value}</p>
      </div>
    </article>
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

function EmptyState({ children }: { children: ReactNode }) {
  return (
    <p className="mt-4 rounded-xl border border-slate-200 bg-white px-4 py-6 text-sm text-slate-500">
      {children}
    </p>
  );
}

function CourseMetric({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof BookOpen;
  label: string;
  value: number;
}) {
  return (
    <div className="flex items-center gap-2">
      <Icon size={15} className="text-slate-400" aria-hidden="true" />
      <span>
        {label}: <span className="font-semibold text-slate-700">{value}</span>
      </span>
    </div>
  );
}

function CoursesLoading() {
  return <PageSkeleton rows={5} />;
}
