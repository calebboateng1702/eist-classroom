import {
  ArrowUpRight,
  Bell,
  BookOpen,
  CalendarCheck,
  CalendarDays,
  ClipboardList,
  FileText,
  GraduationCap,
  LayoutDashboard,
  Settings2,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { SignOutButton } from "@/app/sign-out-button";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";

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
  const [unreadNotifications, recentNotifications] = await Promise.all([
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
      take: 4,
    }),
  ]);

  const displayName = `${user.firstName} ${user.lastName}`.trim();
  const roleNames = user.roles.map((role) =>
    role.replaceAll("_", " ").toLowerCase(),
  );
  const canUseAttendance = [
    "attendance.manage",
    "attendance.record",
    "attendance.view.all",
    "attendance.view.assigned",
    "attendance.view.own",
  ].some((permission) => user.permissions.includes(permission));
  const canUseAssignments = [
    "assignments.manage",
    "assignments.manage.assigned",
    "assignments.submit.own",
  ].some((permission) => user.permissions.includes(permission));
  const canUseQuizzes = [
    "quizzes.manage",
    "quizzes.manage.assigned",
    "quizzes.take.own",
  ].some((permission) => user.permissions.includes(permission));
  const canUseMaterials = [
    "materials.manage",
    "materials.manage.assigned",
    "materials.view.assigned",
    "materials.view.enrolled",
  ].some((permission) => user.permissions.includes(permission));
  const canViewReports = [
    "reports.view.all",
    "reports.view.assigned",
    "reports.view.own",
  ].some((permission) => user.permissions.includes(permission));
  const canViewAnnouncements = [
    "announcements.manage",
    "announcements.manage.assigned",
    "announcements.view.targeted",
  ].some((permission) => user.permissions.includes(permission));
  const canViewCourses = [
    "courses.manage",
    "courses.view.assigned",
    "courses.view.enrolled",
  ].some((permission) => user.permissions.includes(permission));
  const canViewTimetable = [
    "academic.manage",
    "courses.manage",
    "courses.view.assigned",
    "courses.view.enrolled",
    "attendance.view.all",
    "attendance.view.assigned",
    "attendance.view.own",
  ].some((permission) => user.permissions.includes(permission));
  const canViewCalendar = [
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
    "announcements.manage",
    "announcements.manage.assigned",
    "announcements.view.targeted",
    "reports.view.all",
    "reports.view.assigned",
  ].some((permission) => user.permissions.includes(permission));
  const mobileQuickLinks = [
    { href: "/courses", label: "Courses", enabled: canViewCourses },
    { href: "/attendance", label: "Attendance", enabled: canUseAttendance },
    { href: "/calendar", label: "Calendar", enabled: canViewCalendar },
    { href: "/timetable", label: "Timetable", enabled: canViewTimetable },
    { href: "/assignments", label: "Assignments", enabled: canUseAssignments },
    { href: "/quizzes", label: "Quizzes", enabled: canUseQuizzes },
    { href: "/materials", label: "Materials", enabled: canUseMaterials },
    { href: "/reports", label: "Reports", enabled: canViewReports },
    { href: "/announcements", label: "Announcements", enabled: canViewAnnouncements },
    {
      href: "/admin/academics",
      label: "Academic management",
      enabled: user.permissions.includes("academic.manage"),
    },
    {
      href: "/admin/users",
      label: "Account provisioning",
      enabled: user.permissions.includes("users.manage"),
    },
  ].filter((link) => link.enabled);

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top_right,_rgba(219,234,254,0.48),_transparent_34%),#f4f7fb] text-slate-900">
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col overflow-y-auto border-r border-slate-200/80 bg-white/90 px-5 py-6 shadow-[8px_0_32px_-28px_rgba(15,23,42,0.24)] backdrop-blur-xl lg:flex">
        <Link href="/" className="flex items-center gap-3" aria-label="EIST Classroom home">
          <span className="flex size-11 items-center justify-center rounded-2xl bg-gradient-to-br from-[#174a7e] to-[#102a43] text-white shadow-lg shadow-blue-950/15">
            <GraduationCap size={23} aria-hidden="true" />
          </span>
          <span>
            <span className="block text-sm font-bold tracking-wide">EIST</span>
            <span className="block text-xs text-slate-500">CLASSROOM</span>
          </span>
        </Link>

        <p className="mb-3 mt-10 px-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
          Workspace
        </p>
        <nav aria-label="Main navigation">
          <Link
            href="/"
            aria-current="page"
            className="flex items-center gap-3 rounded-xl bg-blue-50 px-3 py-2.5 text-sm font-semibold text-[#174a7e] shadow-sm shadow-blue-900/5"
          >
            <LayoutDashboard size={18} aria-hidden="true" />
            Overview
          </Link>
          <Link
            href="/notifications"
            className="mt-1 flex items-center justify-between rounded-xl px-3 py-2.5 text-sm text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
          >
            <span className="flex items-center gap-3">
              <Bell size={18} aria-hidden="true" />
              Notifications
            </span>
            {unreadNotifications > 0 ? (
              <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-semibold text-blue-800">
                {unreadNotifications > 99 ? "99+" : unreadNotifications}
              </span>
            ) : null}
          </Link>
          <Link
            href="/settings"
            className="mt-1 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
          >
            <Settings2 size={18} aria-hidden="true" />
            Account settings
          </Link>
          {user.permissions.includes("academic.manage") ? (
            <Link
              href="/admin/academics"
              className="mt-1 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
            >
              <Settings2 size={18} aria-hidden="true" />
              Academic management
            </Link>
          ) : null}
          {user.permissions.includes("users.manage") ? (
            <Link
              href="/admin/users"
              className="mt-1 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
            >
              <Settings2 size={18} aria-hidden="true" />
              Account provisioning
            </Link>
          ) : null}
          {canUseAttendance ? (
            <Link
              href="/attendance"
              className="mt-1 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
            >
              <CalendarCheck size={18} aria-hidden="true" />
              Attendance
            </Link>
          ) : null}
          {canViewCalendar ? (
            <Link
              href="/calendar"
              className="mt-1 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
            >
              <CalendarDays size={18} aria-hidden="true" />
              Calendar
            </Link>
          ) : null}
          {canViewTimetable ? (
            <Link
              href="/timetable"
              className="mt-1 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
            >
              <CalendarDays size={18} aria-hidden="true" />
              Weekly timetable
            </Link>
          ) : null}
          {canViewCourses ? (
            <Link
              href="/courses"
              className="mt-1 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
            >
              <BookOpen size={18} aria-hidden="true" />
              Courses
            </Link>
          ) : null}
          {canUseAssignments ? (
            <Link
              href="/assignments"
              className="mt-1 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
            >
              <ClipboardList size={18} aria-hidden="true" />
              Assignments
            </Link>
          ) : null}
          {canUseQuizzes ? (
            <Link
              href="/quizzes"
              className="mt-1 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
            >
              <ClipboardList size={18} aria-hidden="true" />
              Quizzes
            </Link>
          ) : null}
          {canUseMaterials ? (
            <Link
              href="/materials"
              className="mt-1 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
            >
              <FileText size={18} aria-hidden="true" />
              Learning materials
            </Link>
          ) : null}
          {canViewReports ? (
            <Link
              href="/reports"
              className="mt-1 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
            >
              <ClipboardList size={18} aria-hidden="true" />
              Reports
            </Link>
          ) : null}
          {canViewAnnouncements ? (
            <Link
              href="/announcements"
              className="mt-1 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
            >
              <FileText size={18} aria-hidden="true" />
              Announcements
            </Link>
          ) : null}
        </nav>

        <div className="mt-auto rounded-2xl border border-slate-200/80 bg-gradient-to-br from-slate-50 to-blue-50/60 p-4">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-700">
            <ShieldCheck size={16} className="text-emerald-700" aria-hidden="true" />
            Protected workspace
          </div>
          <p className="text-xs leading-5 text-slate-500">
            Your account and access are managed securely.
          </p>
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex min-h-16 items-center justify-between border-b border-slate-200/80 bg-white/85 px-5 backdrop-blur-xl sm:px-8">
          <div>
            <p className="text-xs text-slate-500">EIST CLASSROOM</p>
            <p className="text-sm font-semibold">Overview</p>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/notifications"
              aria-label={
                unreadNotifications > 0
                  ? `Notifications, ${unreadNotifications} unread`
                  : "Notifications"
              }
              className="relative rounded-xl p-2.5 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
            >
              <Bell size={19} aria-hidden="true" />
              {unreadNotifications > 0 ? (
                <span className="absolute -right-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full bg-red-600 text-[9px] font-bold text-white">
                  {unreadNotifications > 9 ? "9+" : unreadNotifications}
                </span>
              ) : null}
            </Link>
            <Link
              href="/settings"
              aria-label="Account settings"
              className="rounded-xl p-2.5 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
            >
              <Settings2 size={19} aria-hidden="true" />
            </Link>
            <div className="hidden text-right sm:block">
              <p className="text-sm font-semibold">{displayName}</p>
              <p className="text-xs capitalize text-slate-500">
                {roleNames.length ? roleNames.join(", ") : "No role assigned"}
              </p>
            </div>
            <SignOutButton />
          </div>
        </header>

        {mobileQuickLinks.length ? (
          <nav
            aria-label="Quick navigation"
            className="flex gap-2 overflow-x-auto border-b border-slate-200/80 bg-white/80 px-5 py-3 backdrop-blur-xl lg:hidden sm:px-8"
          >
            {mobileQuickLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-[#174a7e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#174a7e]"
              >
                {link.label}
              </Link>
            ))}
          </nav>
        ) : null}

        <main className="mx-auto max-w-6xl px-5 py-7 sm:px-8 sm:py-10">
          <section className="relative isolate overflow-hidden rounded-[2rem] bg-gradient-to-br from-[#102a43] via-[#174a7e] to-[#0d2642] p-6 text-white shadow-[0_24px_70px_-34px_rgba(16,42,67,0.72)] ring-1 ring-white/10 sm:p-10">
            <div
              aria-hidden="true"
              className="absolute -right-20 -top-24 size-72 rounded-full border-[34px] border-white/[0.06] sm:size-96"
            />
            <div className="relative z-10 max-w-2xl">
              <p className="mb-3 inline-flex rounded-full border border-white/15 bg-white/[0.08] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-blue-100">
                Your learning workspace
              </p>
              <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
                Welcome, {user.firstName}.
              </h1>
              <p className="mt-3 max-w-xl text-sm leading-7 text-blue-100 sm:text-base">
                Access your courses and the learning activities enabled for your classes.
              </p>
              <div className="mt-6 flex flex-wrap gap-2">
                {roleNames.length ? (
                  roleNames.map((role) => (
                    <span
                      key={role}
                      className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs capitalize"
                    >
                      {role}
                    </span>
                  ))
                ) : (
                  <span className="rounded-full border border-amber-200/50 bg-amber-100/10 px-3 py-1 text-xs text-amber-100">
                    Role assignment required
                  </span>
                )}
              </div>
            </div>
            <div className="absolute bottom-8 right-10 hidden size-36 items-center justify-center rounded-[2rem] border border-white/10 bg-white/[0.06] shadow-inner sm:flex" aria-hidden="true">
              <GraduationCap size={76} strokeWidth={1} className="text-white/30" />
            </div>
          </section>

          {recentNotifications.length ? (
            <section className="mt-8" aria-labelledby="latest-notifications-heading">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <h2
                    id="latest-notifications-heading"
                    className="text-lg font-semibold tracking-tight"
                  >
                    Latest notifications
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    New course work and updates for you.
                  </p>
                </div>
                <Link
                  href="/notifications"
                  className="text-sm font-semibold text-[#174a7e] hover:underline"
                >
                  View all
                </Link>
              </div>
              <ul className="grid gap-3 sm:grid-cols-2">
                {recentNotifications.map((notification) => (
                  <li key={notification.id}>
                    <Link
                      href={notificationDestination(notification.type)}
                      className={`block h-full rounded-xl border p-4 transition hover:border-blue-300 hover:bg-blue-50/60 ${
                        notification.readAt
                          ? "border-slate-200 bg-white"
                          : "border-blue-200 bg-blue-50/50"
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        {!notification.readAt ? (
                          <span
                            aria-label="Unread"
                            className="mt-1.5 size-2 shrink-0 rounded-full bg-blue-700"
                          />
                        ) : (
                          <Bell
                            size={15}
                            aria-hidden="true"
                            className="mt-1 shrink-0 text-slate-400"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900">
                            {notification.title}
                          </p>
                          <p className="mt-1 line-clamp-2 text-sm leading-5 text-slate-600">
                            {notification.message}
                          </p>
                          <p className="mt-2 text-xs text-slate-400">
                            {notification.type.replaceAll("_", " ")} ·{" "}
                            {formatNotificationDate(notification.createdAt)}
                          </p>
                        </div>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="mt-9">
            <div className="mb-4 flex items-end justify-between">
              <div>
                <h2 className="text-xl font-semibold tracking-tight">Your classroom</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Open your courses and learning tools.
                </p>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {canUseAttendance ? (
                <Link
                  href="/attendance"
                  className="group rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-sm shadow-slate-900/[0.025] transition duration-200 hover:-translate-y-1 hover:border-blue-200 hover:shadow-xl hover:shadow-blue-950/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#174a7e]"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex size-10 items-center justify-center rounded-lg bg-blue-50 text-[#174a7e]">
                      <CalendarCheck size={19} aria-hidden="true" />
                    </span>
                    <ArrowUpRight size={16} className="text-slate-400" aria-hidden="true" />
                  </div>
                  <h3 className="mt-5 text-sm font-semibold">Attendance</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    View sessions and manage check-ins
                  </p>
                </Link>
              ) : null}
              {canViewCalendar ? (
                <Link
                  href="/calendar"
                  className="group rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-sm shadow-slate-900/[0.025] transition duration-200 hover:-translate-y-1 hover:border-blue-200 hover:shadow-xl hover:shadow-blue-950/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#174a7e]"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex size-10 items-center justify-center rounded-lg bg-blue-50 text-[#174a7e]">
                      <CalendarDays size={19} aria-hidden="true" />
                    </span>
                    <ArrowUpRight size={16} className="text-slate-400" aria-hidden="true" />
                  </div>
                  <h3 className="mt-5 text-sm font-semibold">Calendar</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Keep track of classes and assessment dates
                  </p>
                </Link>
              ) : null}
              {canViewTimetable ? (
                <Link
                  href="/timetable"
                  className="group rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-sm shadow-slate-900/[0.025] transition duration-200 hover:-translate-y-1 hover:border-blue-200 hover:shadow-xl hover:shadow-blue-950/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#174a7e]"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex size-10 items-center justify-center rounded-lg bg-blue-50 text-[#174a7e]">
                      <CalendarDays size={19} aria-hidden="true" />
                    </span>
                    <ArrowUpRight size={16} className="text-slate-400" aria-hidden="true" />
                  </div>
                  <h3 className="mt-5 text-sm font-semibold">Weekly timetable</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    View recurring current-semester class meetings
                  </p>
                </Link>
              ) : null}
              {canViewCourses ? (
                <Link
                  href="/courses"
                  className="group rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-sm shadow-slate-900/[0.025] transition duration-200 hover:-translate-y-1 hover:border-blue-200 hover:shadow-xl hover:shadow-blue-950/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#174a7e]"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex size-10 items-center justify-center rounded-lg bg-blue-50 text-[#174a7e]">
                      <BookOpen size={19} aria-hidden="true" />
                    </span>
                    <ArrowUpRight size={16} className="text-slate-400" aria-hidden="true" />
                  </div>
                  <h3 className="mt-5 text-sm font-semibold">Courses</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    View course offerings and learning activity
                  </p>
                </Link>
              ) : null}
              {canUseAssignments ? (
                <Link
                  href="/assignments"
                  className="group rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-sm shadow-slate-900/[0.025] transition duration-200 hover:-translate-y-1 hover:border-blue-200 hover:shadow-xl hover:shadow-blue-950/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#174a7e]"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex size-10 items-center justify-center rounded-lg bg-blue-50 text-[#174a7e]">
                      <ClipboardList size={19} aria-hidden="true" />
                    </span>
                    <ArrowUpRight size={16} className="text-slate-400" aria-hidden="true" />
                  </div>
                  <h3 className="mt-5 text-sm font-semibold">Assignments</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Create, submit, and grade course work
                  </p>
                </Link>
              ) : null}
              {canUseQuizzes ? (
                <Link
                  href="/quizzes"
                  className="group rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-sm shadow-slate-900/[0.025] transition duration-200 hover:-translate-y-1 hover:border-blue-200 hover:shadow-xl hover:shadow-blue-950/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#174a7e]"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex size-10 items-center justify-center rounded-lg bg-blue-50 text-[#174a7e]">
                      <ClipboardList size={19} aria-hidden="true" />
                    </span>
                    <ArrowUpRight size={16} className="text-slate-400" aria-hidden="true" />
                  </div>
                  <h3 className="mt-5 text-sm font-semibold">Quizzes</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Build, take, and review timed quizzes
                  </p>
                </Link>
              ) : null}
              {canUseMaterials ? (
                <Link
                  href="/materials"
                  className="group rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-sm shadow-slate-900/[0.025] transition duration-200 hover:-translate-y-1 hover:border-blue-200 hover:shadow-xl hover:shadow-blue-950/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#174a7e]"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex size-10 items-center justify-center rounded-lg bg-blue-50 text-[#174a7e]">
                      <FileText size={19} aria-hidden="true" />
                    </span>
                    <ArrowUpRight size={16} className="text-slate-400" aria-hidden="true" />
                  </div>
                  <h3 className="mt-5 text-sm font-semibold">Learning materials</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Share and access course resources
                  </p>
                </Link>
              ) : null}
              {canViewReports ? (
                <Link
                  href="/reports"
                  className="group rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-sm shadow-slate-900/[0.025] transition duration-200 hover:-translate-y-1 hover:border-blue-200 hover:shadow-xl hover:shadow-blue-950/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#174a7e]"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex size-10 items-center justify-center rounded-lg bg-blue-50 text-[#174a7e]">
                      <ClipboardList size={19} aria-hidden="true" />
                    </span>
                    <ArrowUpRight size={16} className="text-slate-400" aria-hidden="true" />
                  </div>
                  <h3 className="mt-5 text-sm font-semibold">Reports</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Review learning and course activity
                  </p>
                </Link>
              ) : null}
              {canViewAnnouncements ? (
                <Link
                  href="/announcements"
                  className="group rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-sm shadow-slate-900/[0.025] transition duration-200 hover:-translate-y-1 hover:border-blue-200 hover:shadow-xl hover:shadow-blue-950/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#174a7e]"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex size-10 items-center justify-center rounded-lg bg-blue-50 text-[#174a7e]">
                      <FileText size={19} aria-hidden="true" />
                    </span>
                    <ArrowUpRight size={16} className="text-slate-400" aria-hidden="true" />
                  </div>
                  <h3 className="mt-5 text-sm font-semibold">Announcements</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Share and read classroom updates
                  </p>
                </Link>
              ) : null}
            </div>
          </section>

          <section className="mt-8 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                <ShieldCheck size={18} aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-sm font-semibold">Account access</h2>
                <p className="mt-1 text-sm leading-6 text-slate-600">
                  Signed in as <span className="font-medium">{user.email}</span>.
                  Protected actions will check your account status and assigned
                  permissions on the server.
                </p>
              </div>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}

function WorkspaceLoading() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f5f7fa] px-5">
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
