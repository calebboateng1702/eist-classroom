
import {
  ArrowUpRight,
  Bell,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  FileText,
  Megaphone,
  Presentation,
  Settings2,
  Users,
  GraduationCap,
  BarChart3,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { WorkspaceShell } from "@/components/layout/workspace-shell";
import {
  canAccessCalendar,
  getCalendarEvents,
} from "@/lib/calendar-events";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";

type DashboardLink = {
  href: string;
  label: string;
  description: string;
  icon: LucideIcon;
  enabled: boolean;
};

type DashboardStats = {
  students: number;
  lecturers: number;
  courses: number;
  attendanceSessions: number;
};

export default function Home() {
  return (
    <Suspense fallback={<WorkspaceLoading />}>
      <AuthenticatedHome />
    </Suspense>
  );
}

async function AuthenticatedHome() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  const isAdministrator = user.roles.includes("ADMINISTRATOR");
  const isLecturer = user.roles.includes("LECTURER");
  const isTeachingAssistant = user.roles.includes("TEACHING_ASSISTANT");
  const isStudent = user.roles.includes("STUDENT");

  const now = new Date();

  const upcomingPresentationsPromise = canAccessCalendar(user)
    ? getCalendarEvents(
        user,
        now,
        new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000),
      ).then((events) =>
        events
          .filter((event) => event.kind === "presentation")
          .slice(0, 5),
      )
    : Promise.resolve([]);

  // Administrator statistics are queried only for administrators.
  const administratorStatsPromise: Promise<DashboardStats | null> =
    isAdministrator
      ? Promise.all([
          prisma.student.count({
            where: {
              user: {
                status: "ACTIVE",
              },
              enrollments: {
                some: {
                  isActive: true,
                  academicYear: {
                    isCurrent: true,
                  },
                },
              },
            },
          }),

          prisma.staff.count({
            where: {
              user: {
                status: "ACTIVE",
                userRoles: {
                  some: {
                    role: {
                      name: "LECTURER",
                    },
                  },
                },
              },
            },
          }),

          prisma.courseOffering.count({
            where: {
              academicYear: {
                isCurrent: true,
              },
            },
          }),

          prisma.attendanceSession.count({
            where: {
              courseOffering: {
                academicYear: {
                  isCurrent: true,
                },
              },
            },
          }),
        ]).then(
          ([
            students,
            lecturers,
            courses,
            attendanceSessions,
          ]) => ({
            students,
            lecturers,
            courses,
            attendanceSessions,
          }),
        )
      : Promise.resolve(null);

  const [
    unreadNotifications,
    recentNotifications,
    upcomingPresentations,
    administratorStats,
  ] = await Promise.all([
    prisma.notification.count({
      where: {
        userId: user.id,
        readAt: null,
      },
    }),

    prisma.notification.findMany({
      where: {
        userId: user.id,
      },
      select: {
        id: true,
        type: true,
        title: true,
        message: true,
        readAt: true,
        createdAt: true,
      },
      orderBy: {
        createdAt: "desc",
      },
      take: 3,
    }),

    upcomingPresentationsPromise,
    administratorStatsPromise,
  ]);

  const has = (...permissions: string[]) =>
    permissions.some((permission) =>
      user.permissions.includes(permission),
    );

  // Keep permission-based visibility for every dashboard link.
  const featureLinks: DashboardLink[] = [
    {
      href: "/courses",
      label: "Courses",
      description:
        "Explore your course offerings and course information.",
      icon: BookOpen,
      enabled: has(
        "courses.manage",
        "courses.view.assigned",
        "courses.view.enrolled",
      ),
    },
    {
      href: "/attendance",
      label: "Attendance",
      description:
        "View attendance sessions and manage course check-ins.",
      icon: CalendarCheck,
      enabled: has(
        "attendance.manage",
        "attendance.record",
        "attendance.view.all",
        "attendance.view.assigned",
        "attendance.view.own",
      ),
    },
    {
      href: "/assignments",
      label: "Assignments",
      description:
        "Create, submit, and review course assignments.",
      icon: ClipboardList,
      enabled: has(
        "assignments.manage",
        "assignments.manage.assigned",
        "assignments.submit.own",
      ),
    },
    {
      href: "/quizzes",
      label: "Quizzes",
      description:
        "Create, take, and review timed course quizzes.",
      icon: ClipboardCheck,
      enabled: has(
        "quizzes.manage",
        "quizzes.manage.assigned",
        "quizzes.take.own",
        "quizzes.results.own",
        "quizzes.results.assigned",
        "quizzes.results.all",
      ),
    },
    {
      href: "/presentations",
      label: "Presentations",
      description:
        "Manage presentation assessments and view your assignments.",
      icon: Presentation,
      enabled: has(
        "presentations.manage",
        "presentations.manage.assigned",
        "presentations.view.assigned",
        "presentations.view.enrolled",
        "presentations.submit.own",
        "presentations.grade.assigned",
        "presentations.results.own",
      ),
    },
    {
      href: "/materials",
      label: "Learning materials",
      description:
        "Share and access resources for your courses.",
      icon: FileText,
      enabled: has(
        "materials.manage",
        "materials.manage.assigned",
        "materials.view.assigned",
        "materials.view.enrolled",
      ),
    },
    {
      href: "/calendar",
      label: "Calendar",
      description:
        "Keep track of classes, assessments, and course activity.",
      icon: CalendarDays,
      enabled: has(
        "courses.manage",
        "courses.view.assigned",
        "courses.view.enrolled",
        "attendance.manage",
        "attendance.record",
        "attendance.view.all",
        "attendance.view.assigned",
        "attendance.view.own",
        "assignments.manage",
        "assignments.manage.assigned",
        "assignments.submit.own",
        "quizzes.manage",
        "quizzes.manage.assigned",
        "quizzes.take.own",
        "presentations.manage",
        "presentations.manage.assigned",
        "presentations.view.assigned",
        "presentations.view.enrolled",
        "presentations.submit.own",
        "presentations.grade.assigned",
        "presentations.results.own",
        "announcements.manage",
        "announcements.manage.assigned",
        "announcements.view.targeted",
        "reports.view.all",
        "reports.view.assigned",
      ),
    },
    {
      href: "/timetable",
      label: "Lectures timetable",
      description:
        "View the weekly timetable for your current semester.",
      icon: CalendarDays,
      enabled: has(
        "academic.manage",
        "courses.manage",
        "courses.view.assigned",
        "courses.view.enrolled",
        "attendance.view.all",
        "attendance.view.assigned",
        "attendance.view.own",
      ),
    },
    {
      href: "/reports",
      label: "Reports",
      description:
        "Review learning and course activity reports.",
      icon: ClipboardList,
      enabled: has(
        "reports.view.all",
        "reports.view.assigned",
        "reports.view.own",
      ),
    },
    {
      href: "/analytics",
      label: "Academic analytics",
      description:
        "Review role-scoped attendance and assessment summaries.",
      icon: BarChart3,
      enabled: has(
        "analytics.view.all",
        "analytics.view.assigned",
        "analytics.view.own",
      ),
    },
    {
      href: "/feedback",
      label: "Course feedback",
      description:
        "Share course feedback or respond within your teaching scope.",
      icon: Megaphone,
      enabled: has(
        "feedback.manage",
        "feedback.manage.assigned",
        "feedback.submit.own",
        "feedback.view.assigned",
        "feedback.view.own",
      ),
    },
    {
      href: "/announcements",
      label: "Announcements",
      description:
        "Read and share updates for your classroom.",
      icon: Megaphone,
      enabled: has(
        "announcements.manage",
        "announcements.manage.assigned",
        "announcements.view.targeted",
      ),
    },
    {
      href: "/notifications",
      label: "Notifications",
      description:
        unreadNotifications > 0
          ? `${unreadNotifications} unread update${
              unreadNotifications === 1 ? "" : "s"
            } in your inbox.`
          : "View your classroom updates and activity.",
      icon: Bell,
      enabled: true,
    },
    {
      href: "/admin/academics",
      label: "Academic management",
      description:
        "Manage academic years, classes, and course offerings.",
      icon: Settings2,
      enabled: has("academic.manage"),
    },
    {
      href: "/admin/users",
      label: "User accounts",
      description:
        "Provision and manage classroom accounts.",
      icon: Users,
      enabled: has("users.manage"),
    },
  ];

  const visibleLinks = featureLinks.filter(
    ({ enabled }) => enabled,
  );

  const navigationLinks = visibleLinks.map(
    ({ href, label, icon }) => ({
      href,
      label,
      icon,
    }),
  );

  const roles = user.roles.map((role) =>
    role.replaceAll("_", " ").toLowerCase(),
  );

  const dashboardHeading = isAdministrator
    ? "Department overview"
    : isLecturer
      ? "Teaching workspace"
      : isTeachingAssistant
        ? "Teaching support workspace"
        : isStudent
          ? "My learning dashboard"
          : "Your workspace";

  const dashboardDescription = isAdministrator
    ? "Manage departmental operations and monitor academic activities."
    : isLecturer
      ? "Manage your courses, teaching activities and student assessments."
      : isTeachingAssistant
        ? "Support teaching activities and access your assigned academic tasks."
        : isStudent
          ? "Access your courses, learning materials and academic activities."
          : "Access your learning and academic workspace.";

  // Group administrator shortcuts without changing permission filtering.
  const administrationLinks = visibleLinks.filter(({ href }) =>
    ["/admin/academics", "/admin/users"].includes(href),
  );

  const academicDeliveryLinks = visibleLinks.filter(({ href }) =>
    [
      "/courses",
      "/attendance",
      "/assignments",
      "/quizzes",
      "/presentations",
      "/materials",
      "/announcements",
      "/calendar",
      "/timetable",
    ].includes(href),
  );

  const monitoringLinks = visibleLinks.filter(({ href }) =>
    [
      "/reports",
      "/analytics",
      "/feedback",
      "/notifications",
    ].includes(href),
  );

  return (
    <WorkspaceShell
      links={navigationLinks}
      firstName={user.firstName}
      lastName={user.lastName}
      email={user.email}
      roles={roles}
      unreadNotifications={unreadNotifications}
    >
      {/* Dashboard heading */}
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#006b3f]">
            EIST Classroom
          </p>

          <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            {dashboardHeading}
          </h1>

          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
            {dashboardDescription}
          </p>
        </div>

        {isAdministrator && (
          <div className="flex items-center gap-2 rounded-lg border border-[#dcebe0] bg-[#f0f8f2] px-3 py-2 text-xs font-medium text-[#006b3f]">
            <span className="size-2 rounded-full bg-[#16834f]" />
            Administrator access
          </div>
        )}
      </div>

      {/* Administrator statistics */}
      {isAdministrator && administratorStats && (
        <section
          aria-label="Department statistics"
          className="mb-8"
        >
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Department at a glance
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Current academic year overview
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-4">
            <StatCard
              label="Active students"
              value={administratorStats.students}
              icon={Users}
              description="Currently enrolled students"
            />

            <StatCard
              label="Active lecturers"
              value={administratorStats.lecturers}
              icon={GraduationCap}
              description="Lecturers with active accounts"
            />

            <StatCard
              label="Course offerings"
              value={administratorStats.courses}
              icon={BookOpen}
              description="Current academic year"
            />

            <StatCard
              label="Attendance sessions"
              value={administratorStats.attendanceSessions}
              icon={CalendarCheck}
              description="Current academic year"
            />
          </div>
        </section>
      )}

      {/* Administrator dashboard sections */}
      {isAdministrator ? (
        <div className="space-y-8">
          <DashboardSection
            title="Department administration"
            description="Manage the academic structure and user access across the department."
            links={administrationLinks}
            columns="sm:grid-cols-2"
          />

          <DashboardSection
            title="Teaching and learning"
            description="Access the tools used to deliver and manage academic activities."
            links={academicDeliveryLinks}
            columns="sm:grid-cols-2 xl:grid-cols-3"
          />

          <DashboardSection
            title="Monitoring and reports"
            description="Monitor academic performance, review reports and manage feedback."
            links={monitoringLinks}
            columns="sm:grid-cols-2 xl:grid-cols-4"
          />
        </div>
      ) : (
        /* Lecturer, teaching assistant and student dashboard */
        <DashboardSection
          title="Your classroom tools"
          description="Quick access to the features available to your account."
          links={visibleLinks}
          columns="sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4"
        />
      )}

      {/* Dashboard activity sections */}
      <div className="mt-8 grid grid-cols-1 gap-5 xl:grid-cols-2">
        {/* Upcoming presentations */}
        {upcomingPresentations.length > 0 && (
          <section
            aria-labelledby="upcoming-presentations-heading"
            className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2
                  id="upcoming-presentations-heading"
                  className="font-semibold text-slate-900"
                >
                  Upcoming presentations
                </h2>

                <p className="mt-1 text-xs text-slate-500">
                  Your presentation entries over the next 14 days.
                </p>
              </div>

              <Link
                href="/calendar"
                className="shrink-0 text-sm font-semibold text-[#006b3f] hover:underline"
              >
                Calendar
              </Link>
            </div>

            <ul className="divide-y divide-slate-100">
              {upcomingPresentations.map((event) => (
                <li key={event.id}>
                  <Link
                    href={event.href}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg py-3 transition hover:bg-[#f8fbf8]"
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-slate-900">
                        {event.title}
                      </span>

                      <span className="mt-1 block text-xs text-slate-500">
                        {event.course} · {event.description}
                      </span>
                    </span>

                    <time
                      dateTime={event.startsAt.toISOString()}
                      className="text-xs font-medium text-slate-500"
                    >
                      {formatNotificationDate(event.startsAt)} ·{" "}
                      {formatNotificationTime(event.startsAt)}
                    </time>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Latest notifications */}
        {recentNotifications.length > 0 && (
          <section
            aria-labelledby="latest-updates-heading"
            className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h2
                  id="latest-updates-heading"
                  className="font-semibold text-slate-900"
                >
                  Latest updates
                </h2>

                <p className="mt-1 text-xs text-slate-500">
                  Recent activity from your classroom.
                </p>
              </div>

              <Link
                href="/notifications"
                className="shrink-0 text-sm font-semibold text-[#006b3f] hover:underline"
              >
                View all
              </Link>
            </div>

            <ul className="divide-y divide-slate-100">
              {recentNotifications.map((notification) => (
                <li key={notification.id}>
                  <Link
                    href={notificationDestination(notification.type)}
                    className="flex items-start gap-3 rounded-lg py-3 transition hover:bg-[#f8fbf8]"
                  >
                    <span
                      aria-hidden="true"
                      className={`mt-2 size-2 shrink-0 rounded-full ${
                        notification.readAt
                          ? "bg-slate-300"
                          : "bg-[#006b3f]"
                      }`}
                    />

                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">
                        {notification.title}
                      </span>

                      <span className="mt-1 line-clamp-2 block text-xs leading-5 text-slate-500">
                        {notification.message}
                      </span>
                    </span>

                    <time
                      dateTime={notification.createdAt.toISOString()}
                      className="shrink-0 text-xs text-slate-400"
                    >
                      {formatNotificationDate(notification.createdAt)}
                    </time>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </WorkspaceShell>
  );
}

/* Dashboard section */
function DashboardSection({
  title,
  description,
  links,
  columns,
}: {
  title: string;
  description: string;
  links: DashboardLink[];
  columns: string;
}) {
  if (links.length === 0) return null;

  return (
    <section aria-label={title}>
      <div className="mb-4">
        <h2 className="text-base font-semibold tracking-tight text-slate-900">
          {title}
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          {description}
        </p>
      </div>

      <div className={`grid grid-cols-1 gap-4 ${columns}`}>
        {links.map((link) => (
          <FeatureCard key={link.href} link={link} />
        ))}
      </div>
    </section>
  );
}

/* Dashboard feature card */
function FeatureCard({ link }: { link: DashboardLink }) {
  const Icon = link.icon;

  return (
    <Link
      href={link.href}
      className="group flex min-h-[145px] flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-[#b9dfc5] hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#006b3f]"
    >
      <div className="flex size-11 items-center justify-center rounded-xl bg-[#e7f4eb] text-[#006b3f] transition group-hover:bg-[#006b3f] group-hover:text-white">
        <Icon
          size={22}
          strokeWidth={1.8}
          aria-hidden="true"
        />
      </div>

      <div className="mt-4 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">
          {link.label}
        </h3>

        <ArrowUpRight
          size={17}
          className="shrink-0 text-[#006b3f] opacity-0 transition group-hover:opacity-100"
          aria-hidden="true"
        />
      </div>

      <p className="mt-1 text-xs leading-5 text-slate-500">
        {link.description}
      </p>
    </Link>
  );
}

/* Administrator statistic card */
function StatCard({
  label,
  value,
  icon: Icon,
  description,
}: {
  label: string;
  value: number;
  icon: LucideIcon;
  description: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-slate-500">
            {label}
          </p>

          <p className="mt-3 text-3xl font-bold tracking-tight text-slate-900">
            {value.toLocaleString("en-GH")}
          </p>
        </div>

        <div className="flex size-11 items-center justify-center rounded-xl bg-[#e7f4eb] text-[#006b3f]">
          <Icon size={22} strokeWidth={1.8} aria-hidden="true" />
        </div>
      </div>

      <p className="mt-3 text-xs text-slate-500">
        {description}
      </p>
    </div>
  );
}

/* Dashboard skeleton loading screen */
function WorkspaceLoading() {
  return (
    <div className="min-h-screen bg-[#f1f4f7]">
      {/* Desktop sidebar skeleton */}
      <aside className="fixed inset-y-0 left-0 hidden w-[260px] border-r border-slate-200 bg-white p-6 lg:block">
        <div className="mb-10 flex items-center gap-3">
          <div className="size-10 animate-pulse rounded-xl bg-slate-200" />
          <div className="h-4 w-32 animate-pulse rounded bg-slate-200" />
        </div>

        <div className="space-y-4">
          {Array.from({ length: 10 }).map((_, index) => (
            <div key={index} className="flex items-center gap-3">
              <div className="size-5 animate-pulse rounded bg-slate-200" />
              <div className="h-3 w-28 animate-pulse rounded bg-slate-200" />
            </div>
          ))}
        </div>
      </aside>

      <div className="lg:pl-[260px]">
        {/* Topbar skeleton */}
        <header className="flex h-20 items-center justify-between bg-[#004b2b] px-6">
          <div className="h-4 w-40 animate-pulse rounded bg-white/20" />

          <div className="flex items-center gap-4">
            <div className="size-9 animate-pulse rounded-full bg-white/20" />
            <div className="size-9 animate-pulse rounded-full bg-white/20" />
          </div>
        </header>

        <main className="space-y-8 px-4 py-6 sm:px-7">
          {/* Heading skeleton */}
          <div className="space-y-3">
            <div className="h-3 w-28 animate-pulse rounded bg-slate-200" />
            <div className="h-8 w-64 animate-pulse rounded bg-slate-200" />
            <div className="h-4 w-80 max-w-full animate-pulse rounded bg-slate-200" />
          </div>

          {/* Statistics skeleton */}
          <section>
            <div className="mb-4 h-4 w-40 animate-pulse rounded bg-slate-200" />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-4">
              {Array.from({ length: 4 }).map((_, index) => (
                <div
                  key={index}
                  className="animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
                >
                  <div className="h-3 w-28 rounded bg-slate-200" />
                  <div className="mt-4 h-8 w-16 rounded bg-slate-200" />
                  <div className="mt-4 h-3 w-36 rounded bg-slate-100" />
                </div>
              ))}
            </div>
          </section>

          {/* Dashboard section skeletons */}
          {Array.from({ length: 3 }).map((_, sectionIndex) => (
            <section key={sectionIndex}>
              <div className="mb-4 space-y-2">
                <div className="h-4 w-44 animate-pulse rounded bg-slate-200" />
                <div className="h-3 w-72 max-w-full animate-pulse rounded bg-slate-100" />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {Array.from({ length: sectionIndex === 0 ? 2 : 3 }).map(
                  (_, cardIndex) => (
                    <div
                      key={cardIndex}
                      className="min-h-[145px] animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
                    >
                      <div className="size-11 rounded-xl bg-slate-200" />
                      <div className="mt-5 h-4 w-32 rounded bg-slate-200" />
                      <div className="mt-3 h-3 w-full rounded bg-slate-100" />
                      <div className="mt-2 h-3 w-2/3 rounded bg-slate-100" />
                    </div>
                  ),
                )}
              </div>
            </section>
          ))}

          {/* Activity skeleton */}
          <section className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            {Array.from({ length: 2 }).map((_, index) => (
              <div
                key={index}
                className="animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
              >
                <div className="mb-5 h-5 w-44 rounded bg-slate-200" />

                {Array.from({ length: 3 }).map((_, row) => (
                  <div
                    key={row}
                    className="flex items-center gap-3 border-t border-slate-100 py-4"
                  >
                    <div className="size-9 rounded-full bg-slate-200" />

                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-2/3 rounded bg-slate-200" />
                      <div className="h-3 w-1/2 rounded bg-slate-100" />
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </section>
        </main>
      </div>
    </div>
  );
}

/* Notification destination helper */
function notificationDestination(type: string) {
  switch (type) {
    case "ASSIGNMENT":
      return "/assignments";

    case "QUIZ":
      return "/quizzes";

    case "GENERAL":
      return "/materials";

    case "FEEDBACK":
      return "/feedback";

    case "PRESENTATION":
      return "/presentations";

    case "ATTENDANCE":
      return "/attendance";

    case "ANNOUNCEMENT":
      return "/announcements";

    default:
      return "/notifications";
  }
}

/* Date formatting helpers */
function formatNotificationDate(value: Date) {
  return new Intl.DateTimeFormat("en-GH", {
    dateStyle: "medium",
    timeZone: "Africa/Accra",
  }).format(value);
}

function formatNotificationTime(value: Date) {
  return new Intl.DateTimeFormat("en-GH", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Accra",
  }).format(value);
}
