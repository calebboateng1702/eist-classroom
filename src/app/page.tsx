import {
  ArrowUpRight,
  Bell,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  FileText,
  GraduationCap,
  LayoutDashboard,
  Menu,
  Megaphone,
  Presentation,
  Settings2,
  ShieldCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SignOutButton } from "@/app/sign-out-button";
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

export default function Home() {
  return (
    <Suspense fallback={<WorkspaceLoading />}>
      <AuthenticatedHome />
    </Suspense>
  );
}

async function AuthenticatedHome() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const now = new Date();
  const upcomingPresentationsPromise = canAccessCalendar(user)
    ? getCalendarEvents(
        user,
        now,
        new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000),
      ).then((events) =>
        events.filter((event) => event.kind === "presentation").slice(0, 5),
      )
    : Promise.resolve([]);
  const [unreadNotifications, recentNotifications, upcomingPresentations] =
    await Promise.all([
    prisma.notification.count({
      where: { userId: user.id, readAt: null },
    }),
    prisma.notification.findMany({
      where: { userId: user.id },
      select: {
        id: true,
        type: true,
        title: true,
        message: true,
        readAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 3,
    }),
    upcomingPresentationsPromise,
  ]);
  const has = (...permissions: string[]) =>
    permissions.some((permission) => user.permissions.includes(permission));

  const featureLinks: DashboardLink[] = [
    {
      href: "/courses",
      label: "Courses",
      description: "Explore your course offerings and course information.",
      icon: BookOpen,
      enabled: has("courses.manage", "courses.view.assigned", "courses.view.enrolled"),
    },
    {
      href: "/attendance",
      label: "Attendance",
      description: "View attendance sessions and manage course check-ins.",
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
      description: "Create, submit, and review course assignments.",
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
      description: "Create, take, and review timed course quizzes.",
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
      description: "Manage presentation assessments and view your assignments.",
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
      description: "Share and access resources for your courses.",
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
      description: "Keep track of classes, assessments, and course activity.",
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
      description: "View the weekly timetable for your current semester.",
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
      description: "Review learning and course activity reports.",
      icon: ClipboardList,
      enabled: has("reports.view.all", "reports.view.assigned", "reports.view.own"),
    },
    {
      href: "/analytics",
      label: "Academic analytics",
      description: "Review role-scoped attendance and assessment summaries.",
      icon: ClipboardList,
      enabled: has("analytics.view.all", "analytics.view.assigned", "analytics.view.own"),
    },
    {
      href: "/feedback",
      label: "Course feedback",
      description: "Share course feedback or respond within your teaching scope.",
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
      description: "Read and share updates for your classroom.",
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
          ? `${unreadNotifications} unread update${unreadNotifications === 1 ? "" : "s"} in your inbox.`
          : "View your classroom updates and activity.",
      icon: Bell,
      enabled: true,
    },
    {
      href: "/admin/academics",
      label: "Academic management",
      description: "Manage academic years, classes, and course offerings.",
      icon: Settings2,
      enabled: has("academic.manage"),
    },
    {
      href: "/admin/users",
      label: "User accounts",
      description: "Provision and manage classroom accounts.",
      icon: Users,
      enabled: has("users.manage"),
    },
  ];
  const visibleLinks = featureLinks.filter(({ enabled }) => enabled);
  const displayName = `${user.firstName} ${user.lastName}`.trim();
  const initials = `${user.firstName.slice(0, 1)}${user.lastName.slice(0, 1)}`.toUpperCase();
  const roles = user.roles.map((role) => role.replaceAll("_", " ").toLowerCase());

  return (
    <div className="min-h-screen bg-[#f1f4f7] text-slate-900">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[276px] flex-col overflow-hidden border-r border-slate-200 bg-white lg:flex">
        <Link
          href="/"
          className="flex h-20 shrink-0 items-center gap-3 border-b border-[#d6ad2b] bg-[#004b2b] px-7 text-white"
          aria-label="EIST Classroom dashboard"
        >
          <span className="flex size-9 items-center justify-center text-[#f2d879]">
            <GraduationCap size={29} strokeWidth={1.8} aria-hidden="true" />
          </span>
          <span className="text-sm font-bold tracking-wide">EIST CLASSROOM</span>
        </Link>

        <p className="px-6 pb-3 pt-5 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">
          Navigation
        </p>
        <nav
          aria-label="Main navigation"
          className="dashboard-sidebar-nav min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-y-contain pb-3"
        >
          <Link
            href="/"
            aria-current="page"
            className="flex h-[52px] items-center gap-3 border-r-[4px] border-[#006b3f] bg-[#dcf2e3] px-6 text-sm font-semibold text-[#006b3f]"
          >
            <LayoutDashboard size={19} aria-hidden="true" />
            Dashboard
          </Link>
          {visibleLinks.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="flex min-h-[50px] items-center gap-3 px-6 text-sm text-slate-800 transition hover:bg-[#eff8f2] hover:text-[#005531]"
            >
              <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
              <span>{label}</span>
              {href === "/notifications" && unreadNotifications > 0 ? (
                <span className="ml-auto rounded-full bg-[#006b3f] px-2 py-0.5 text-[10px] font-semibold text-white">
                  {unreadNotifications > 99 ? "99+" : unreadNotifications}
                </span>
              ) : null}
            </Link>
          ))}
        </nav>
        <div className="mt-auto border-t border-slate-100 px-6 py-4 text-xs leading-5 text-slate-500">
          <span className="flex items-center gap-2 font-semibold text-[#005531]">
            <ShieldCheck size={15} aria-hidden="true" />
            Secure learning workspace
          </span>
        </div>
      </aside>

      <div className="min-h-screen lg:pl-[276px]">
        <header className="portal-banner relative z-20 flex h-20 items-center justify-between px-4 text-white sm:px-7">
          <details className="relative lg:hidden">
            <summary
              aria-label="Toggle navigation menu"
              className="flex size-11 cursor-pointer list-none items-center justify-center rounded-lg text-white hover:bg-white/10 [&::-webkit-details-marker]:hidden"
            >
              <Menu size={22} aria-hidden="true" />
            </summary>
            <nav
              aria-label="Mobile navigation"
              className="absolute left-0 top-14 z-50 max-h-[75vh] w-72 overflow-y-auto rounded-lg border border-slate-200 bg-white py-2 text-slate-900 shadow-xl"
            >
              <Link href="/" className="flex items-center gap-3 bg-[#dcf2e3] px-4 py-3 text-sm font-semibold text-[#006b3f]">
                <LayoutDashboard size={18} aria-hidden="true" />
                Dashboard
              </Link>
              {visibleLinks.map(({ href, label, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-[#eff8f2]"
                >
                  <Icon size={18} aria-hidden="true" />
                  {label}
                </Link>
              ))}
            </nav>
          </details>

          <div className="hidden text-sm font-semibold tracking-wide text-white/90 lg:block">
            Your learning workspace
          </div>
          <div className="ml-auto flex h-full items-center">
            <Link
              href="/notifications"
              aria-label={
                unreadNotifications > 0
                  ? `Notifications, ${unreadNotifications} unread`
                  : "Notifications"
              }
              className="relative mr-2 flex size-10 items-center justify-center rounded-lg text-white/90 hover:bg-white/10"
            >
              <Bell size={19} aria-hidden="true" />
              {unreadNotifications > 0 ? (
                <span className="absolute right-0.5 top-0.5 flex size-4 items-center justify-center rounded-full bg-[#d6ad2b] text-[9px] font-bold text-[#173c2a]">
                  {unreadNotifications > 9 ? "9+" : unreadNotifications}
                </span>
              ) : null}
            </Link>

            <details className="group relative h-full">
              <summary className="flex h-full cursor-pointer list-none items-center gap-3 bg-black/10 px-4 text-sm text-white hover:bg-black/20 [&::-webkit-details-marker]:hidden">
                <span className="flex size-9 items-center justify-center rounded-full border border-white/60 bg-[#dcf2e3] text-xs font-bold text-[#004b2b]">
                  {initials}
                </span>
                <span className="hidden sm:block">{user.firstName}</span>
                <span aria-hidden="true" className="text-xs text-white/70">⌄</span>
              </summary>
              <div className="absolute right-0 top-[calc(100%-2px)] z-50 w-60 overflow-hidden rounded-b-md border border-slate-200 bg-white py-2 text-sm text-slate-800 shadow-lg">
                <div className="border-b border-slate-100 px-4 py-3">
                  <p className="font-semibold">{displayName}</p>
                  <p className="mt-1 truncate text-xs text-slate-500">{user.email}</p>
                  {roles.length ? (
                    <p className="mt-1 text-xs capitalize text-slate-500">{roles.join(", ")}</p>
                  ) : null}
                </div>
                <Link href="/settings" className="block px-4 py-3 hover:bg-slate-50">
                  Profile and settings
                </Link>
                <Link href="/change-password" className="block px-4 py-3 hover:bg-slate-50">
                  Change password
                </Link>
                <div className="border-t border-slate-100 px-4 py-2">
                  <SignOutButton />
                </div>
              </div>
            </details>
          </div>
        </header>

        <main className="min-h-[calc(100vh-128px)] px-4 py-5 sm:px-[26px] sm:py-6">
          <div className="mb-4">
            <h1 className="text-lg font-semibold tracking-tight text-slate-900">
              Your classroom
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Choose a workspace to continue.
            </p>
          </div>
          <section
            aria-label="Classroom features"
            className="grid gap-3 sm:grid-cols-2 sm:gap-[18px] xl:grid-cols-3 2xl:grid-cols-4"
          >
            {visibleLinks.map(({ href, label, description, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                className="group flex min-h-[176px] flex-col rounded-md border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition hover:-translate-y-0.5 hover:border-[#b9dfc5] hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#006b3f] sm:min-h-[240px] sm:p-[18px] 2xl:min-h-[276px]"
              >
                <Icon
                  size={38}
                  strokeWidth={1.6}
                  aria-hidden="true"
                  className="text-slate-900"
                />
                <span className="mt-4 flex items-center justify-between gap-2 text-base font-semibold leading-6 tracking-tight text-[#006b3f] sm:mt-6 sm:text-[18px]">
                  {label}
                  <ArrowUpRight
                    size={17}
                    aria-hidden="true"
                    className="shrink-0 text-[#006b3f] opacity-0 transition group-hover:opacity-100"
                  />
                </span>
                <span className="mt-2 text-sm leading-5 text-slate-700 sm:mt-3 sm:text-[15px] sm:leading-[1.4]">
                  {description}
                </span>
              </Link>
            ))}
          </section>

          {upcomingPresentations.length ? (
            <section className="mt-7" aria-labelledby="upcoming-presentations-heading">
              <div className="mb-3 flex items-end justify-between gap-3">
                <div>
                  <h2 id="upcoming-presentations-heading" className="text-base font-semibold text-slate-900">
                    Upcoming presentations
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">Your assigned presentation entries over the next 14 days.</p>
                </div>
                <Link href="/calendar" className="shrink-0 rounded-md px-2 py-2 text-sm font-semibold text-[#006b3f] hover:bg-[#eff8f2]">
                  Calendar
                </Link>
              </div>
              <ul className="divide-y divide-slate-100 rounded-md border border-slate-200 bg-white">
                {upcomingPresentations.map((event) => (
                  <li key={event.id}>
                    <Link href={event.href} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-[#f8fbf8]">
                      <span>
                        <span className="block text-sm font-semibold text-slate-900">{event.title}</span>
                        <span className="mt-1 block text-xs text-slate-500">{event.course} · {event.description}</span>
                      </span>
                      <time dateTime={event.startsAt.toISOString()} className="text-xs font-medium text-slate-600">
                        {formatNotificationDate(event.startsAt)} · {formatNotificationTime(event.startsAt)}
                      </time>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {recentNotifications.length > 0 ? (
            <section className="mt-7" aria-labelledby="latest-updates-heading">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <h2
                    id="latest-updates-heading"
                    className="text-base font-semibold text-slate-900"
                  >
                    Latest updates
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    Recent activity from your classroom.
                  </p>
                </div>
                <Link
                  href="/notifications"
                  className="shrink-0 rounded-md px-2 py-2 text-sm font-semibold text-[#006b3f] hover:bg-[#eff8f2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#006b3f]"
                >
                  View all
                </Link>
              </div>
              <ul className="divide-y divide-slate-100 rounded-md border border-slate-200 bg-white">
                {recentNotifications.map((notification) => (
                  <li key={notification.id}>
                    <Link
                      href={notificationDestination(notification.type)}
                      className="flex items-start gap-3 px-4 py-3 transition hover:bg-[#f8fbf8] focus-visible:relative"
                    >
                      <span
                        aria-hidden="true"
                        className={`mt-1.5 size-2 shrink-0 rounded-full ${
                          notification.readAt ? "bg-slate-300" : "bg-[#006b3f]"
                        }`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-slate-900">
                          {notification.title}
                        </span>
                        <span className="mt-0.5 block line-clamp-2 text-sm leading-5 text-slate-600">
                          {notification.message}
                        </span>
                      </span>
                      <time
                        dateTime={notification.createdAt.toISOString()}
                        className="shrink-0 pt-0.5 text-xs text-slate-500"
                      >
                        {formatNotificationDate(notification.createdAt)}
                      </time>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </main>

        <footer className="flex min-h-16 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-4 py-4 text-xs text-slate-500 sm:px-[26px]">
          <span>EIST Classroom · KNUST-inspired learning workspace</span>
          <Link href="/settings" className="hover:text-[#006b3f]">
            Account settings
          </Link>
        </footer>
      </div>
    </div>
  );
}

function WorkspaceLoading() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f1f4f7] px-5">
      <p className="text-sm text-slate-500">Loading your secure workspace...</p>
    </main>
  );
}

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
