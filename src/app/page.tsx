import { ArrowRight, CalendarDays, BookOpen, ClipboardCheck, ClipboardList, Settings2, Users, CalendarCheck } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { WorkspaceHeader } from "@/app/workspace-header";
import { DashboardSkeleton } from "@/components/ui/workspace-skeleton";
import {
  canAccessCalendar,
  getCalendarEvents,
  type CalendarEvent,
} from "@/lib/calendar-events";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";

const TIME_ZONE = "Africa/Accra";
const LOOKAHEAD_DAYS = 14;

const kindStyles: Record<CalendarEvent["kind"], { label: string; className: string }> = {
  meeting: { label: "Class", className: "bg-[#e6f3ea] text-[#004b2b]" },
  attendance: { label: "Attendance", className: "bg-[#e8eef7] text-[#274a7d]" },
  assignment: { label: "Due", className: "bg-[#fbf0d0] text-[#6b4d00]" },
  quiz: { label: "Quiz", className: "bg-[#dff1ee] text-[#145e58]" },
  announcement: { label: "Notice", className: "bg-[#eceeea] text-[#3f4a43]" },
  presentation: { label: "Presentation", className: "bg-[#f3e6e0] text-[#7a3a1d]" },
};

export default function Home() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <AuthenticatedHome />
    </Suspense>
  );
}

async function AuthenticatedHome() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const now = new Date();
  const eventsPromise = canAccessCalendar(user)
    ? getCalendarEvents(
        user,
        now,
        new Date(now.getTime() + LOOKAHEAD_DAYS * 24 * 60 * 60 * 1000),
      ).catch(() => [] as CalendarEvent[])
    : Promise.resolve([] as CalendarEvent[]);

  const [unreadNotifications, recentNotifications, events] = await Promise.all([
    prisma.notification.count({ where: { userId: user.id, readAt: null } }),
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
      take: 5,
    }),
    eventsPromise,
  ]);

  const upcoming = events
    .filter((event) => event.startsAt.getTime() >= now.getTime() - 60 * 60 * 1000)
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const weekEnd = now.getTime() + 7 * 24 * 60 * 60 * 1000;
  const thisWeek = upcoming.filter((event) => event.startsAt.getTime() <= weekEnd);
  const nextUp = upcoming[0];
  const days = groupByDay(upcoming.slice(0, 6), now);
  const roles = user.roles.map((role) => role.replaceAll("_", " ").toLowerCase());
  const isAdmin = user.permissions.includes("users.manage") || user.permissions.includes("academic.manage");
  const isLecturer = user.permissions.some((permission) =>
    ["courses.view.assigned", "assignments.manage.assigned", "attendance.record"].includes(permission),
  );
  const dashboardLabel = isAdmin ? "Institution overview" : isLecturer ? "Teaching workspace" : user.roles.includes("STUDENT") ? "Learning workspace" : "Your workspace";
  const dashboardStats = isAdmin
    ? await Promise.all([
        prisma.user.count({ where: { status: "ACTIVE" } }),
        prisma.student.count({ where: { user: { status: "ACTIVE" } } }),
        prisma.staff.count({ where: { user: { status: "ACTIVE" } } }),
        prisma.courseOffering.count(),
      ]).then(([accounts, students, staff, offerings]) => [
        { label: "Active accounts", value: accounts, href: "/admin/users", hint: "Registered users" },
        { label: "Students", value: students, href: "/admin/users", hint: "Active student profiles" },
        { label: "Staff", value: staff, href: "/admin/users", hint: "Active staff profiles" },
        { label: "Course offerings", value: offerings, href: "/admin/academics", hint: "Courses assigned to classes" },
      ])
    : isLecturer
      ? await Promise.all([
          prisma.courseStaff.count({ where: { userId: user.id } }),
          prisma.assignment.count({ where: { courseOffering: { staff: { some: { userId: user.id } } } } }),
          prisma.quiz.count({ where: { courseOffering: { staff: { some: { userId: user.id } } } } }),
          prisma.attendanceSession.count({ where: { isOpen: true, courseOffering: { staff: { some: { userId: user.id } } } } }),
        ]).then(([courses, assignments, quizzes, openAttendance]) => [
          { label: "Assigned courses", value: courses, href: "/courses", hint: "Your course offerings" },
          { label: "Assignments", value: assignments, href: "/assignments", hint: "Across your courses" },
          { label: "Quizzes", value: quizzes, href: "/quizzes", hint: "Across your courses" },
          { label: "Open attendance", value: openAttendance, href: "/attendance", hint: "Sessions accepting attendance" },
        ])
      : user.roles.includes("STUDENT")
        ? await prisma.student.findUnique({ where: { userId: user.id }, select: { id: true } }).then(async (student) => {
            if (!student) return [
              { label: "Enrolled classes", value: 0, href: "/courses", hint: "Your active enrolments" },
              { label: "Submissions", value: 0, href: "/assignments", hint: "Assignments submitted" },
              { label: "Attendance records", value: 0, href: "/attendance", hint: "Recorded attendance" },
              { label: "Unread updates", value: unreadNotifications, href: "/notifications", hint: "New notifications" },
            ];
            const [enrolments, submissions, attendance] = await Promise.all([
              prisma.classEnrollment.count({ where: { studentId: student.id, isActive: true } }),
              prisma.assignmentSubmission.count({ where: { studentId: student.id, status: { in: ["SUBMITTED", "LATE", "GRADED", "RETURNED"] } } }),
              prisma.attendanceRecord.count({ where: { studentId: student.id } }),
            ]);
            return [
              { label: "Enrolled classes", value: enrolments, href: "/courses", hint: "Your active enrolments" },
              { label: "Submissions", value: submissions, href: "/assignments", hint: "Assignments submitted" },
              { label: "Attendance records", value: attendance, href: "/attendance", hint: "Recorded attendance" },
              { label: "Unread updates", value: unreadNotifications, href: "/notifications", hint: "New notifications" },
            ];
          })
        : [
            { label: "Unread updates", value: unreadNotifications, href: "/notifications", hint: "New notifications" },
            { label: "Scheduled this week", value: thisWeek.length, href: "/calendar", hint: "Upcoming activities" },
            { label: "Upcoming events", value: upcoming.length, href: "/calendar", hint: "Next 14 days" },
            { label: "Recent updates", value: recentNotifications.length, href: "/notifications", hint: "Latest notifications" },
          ];
  const quickActions = isAdmin
    ? [
        { href: "/admin/users", label: "Manage users", icon: Users },
        { href: "/admin/academics", label: "Academic setup", icon: Settings2 },
        { href: "/reports", label: "View reports", icon: ClipboardList },
      ]
    : isLecturer
      ? [
          { href: "/attendance", label: "Record attendance", icon: CalendarCheck },
          { href: "/assignments", label: "Manage assignments", icon: ClipboardList },
          { href: "/quizzes", label: "Manage quizzes", icon: ClipboardCheck },
        ]
      : [
          { href: "/courses", label: "My courses", icon: BookOpen },
          { href: "/assignments", label: "Assignments", icon: ClipboardList },
          { href: "/calendar", label: "My timetable", icon: CalendarDays },
        ];

  return (
    <main className="workspace-page">
      <WorkspaceHeader subtitle="Dashboard" />

      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="mb-1 text-xs font-semibold text-[#006b3f]">{dashboardLabel}</p>
          <h1>{greeting(now)}, {user.firstName}</h1>
          <p className="mt-1 text-sm text-[color:var(--muted)]">
            {formatLongDate(now)}
            {roles.length ? <span className="capitalize"> · {roles.join(", ")}</span> : null}
          </p>
        </div>
        <Link href="/calendar" className="inline-flex items-center gap-2 rounded-lg border border-[color:var(--line)] bg-white px-3 py-2 text-sm font-semibold text-[#006b3f] hover:bg-[#eff8f2]">
          View calendar <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </div>

      <section aria-label="Workspace overview" className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        {dashboardStats.map((stat) => (
          <Link key={stat.label} href={stat.href} className="workspace-stat-card group transition-colors hover:border-[#b9d5c2] hover:bg-[#fafcf9]">
            <p className="text-xs font-medium text-[color:var(--muted)]">{stat.label}</p>
            <p className="mt-2 text-2xl font-bold tabular-nums tracking-tight">{stat.value.toLocaleString("en-GH")}</p>
            <p className="mt-1 truncate text-xs text-[color:var(--muted)] group-hover:text-[#006b3f]">{stat.hint}</p>
          </Link>
        ))}
      </section>

      <section aria-label="Quick actions" className="mb-5 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {quickActions.map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} className="workspace-action-link">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#e6f3ea] text-[#006b3f]">
              <Icon size={18} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1 text-sm font-semibold">{label}</span>
            <ArrowRight size={15} className="shrink-0 text-[color:var(--muted)]" aria-hidden="true" />
          </Link>
        ))}
      </section>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(18rem,1fr)]">
        <section
          aria-labelledby="coming-up-heading"
          className="overflow-hidden rounded-xl border border-[color:var(--line)] bg-white"
        >
          <div className="flex items-center justify-between gap-3 px-5 py-4">
            <div>
              <h2 id="coming-up-heading" className="text-base font-semibold">
                Coming up
              </h2>
              <p className="mt-0.5 text-xs text-[color:var(--muted)]">
                Classes, deadlines and assessments for the next {LOOKAHEAD_DAYS} days
              </p>
            </div>
            {canAccessCalendar(user) ? (
              <Link
                href="/calendar"
                className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm font-semibold text-[#006b3f] hover:bg-[#eff8f2]"
              >
                Calendar
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            ) : null}
          </div>

          {days.length ? (
            days.map((day) => (
              <div key={day.key}>
                <p className="border-t border-[color:var(--line)] bg-[#f6f8f5] px-5 py-1.5 text-xs font-semibold text-[color:var(--muted)]">
                  {day.label}
                </p>
                {day.events.map((event) => {
                  const kind = kindStyles[event.kind];
                  return (
                    <Link key={event.id} href={event.href} className="day-sheet-row">
                      <time
                        dateTime={event.startsAt.toISOString()}
                        className="pt-0.5 text-sm font-semibold tabular-nums"
                      >
                        {formatTime(event.startsAt)}
                      </time>
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold">{event.title}</span>
                          <span className={`kind-chip ${kind.className}`}>{kind.label}</span>
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-[color:var(--muted)]">
                          {[event.course, event.description].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                    </Link>
                  );
                })}
              </div>
            ))
          ) : (
            <div className="border-t border-[color:var(--line)] px-5 py-10 text-center">
              <span className="mx-auto flex size-10 items-center justify-center rounded-full bg-[#e6f3ea] text-[#006b3f]">
                <CalendarDays size={20} aria-hidden="true" />
              </span>
              <p className="mt-3 text-sm font-semibold">Nothing scheduled</p>
              <p className="mx-auto mt-1 max-w-xs text-xs leading-5 text-[color:var(--muted)]">
                Classes, assignment deadlines and quizzes for the next {LOOKAHEAD_DAYS} days
                will show up here.
              </p>
            </div>
          )}
        </section>

        <section
          aria-labelledby="updates-heading"
          className="overflow-hidden rounded-xl border border-[color:var(--line)] bg-white"
        >
          <div className="flex items-center justify-between gap-3 px-5 py-4">
            <h2 id="updates-heading" className="text-base font-semibold">
              Latest updates
            </h2>
            <Link
              href="/notifications"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm font-semibold text-[#006b3f] hover:bg-[#eff8f2]"
            >
              View all
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
          {recentNotifications.length ? (
            <ul>
              {recentNotifications.map((notification) => (
                <li key={notification.id} className="border-t border-[color:var(--line)]">
                  <Link
                    href={notificationDestination(notification.type)}
                    className="flex items-start gap-3 px-5 py-3 transition-colors hover:bg-[#fafcf9]"
                  >
                    <span
                      aria-hidden="true"
                      className={`mt-1.5 size-2 shrink-0 rounded-full ${
                        notification.readAt ? "bg-slate-300" : "bg-[#006b3f]"
                      }`}
                    />
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block truncate text-sm ${
                          notification.readAt ? "font-medium" : "font-semibold"
                        }`}
                      >
                        {notification.title}
                      </span>
                      <span className="mt-0.5 line-clamp-2 block text-xs leading-5 text-[color:var(--muted)]">
                        {notification.message}
                      </span>
                      <time
                        dateTime={notification.createdAt.toISOString()}
                        className="mt-1 block text-xs text-[color:var(--muted)]"
                      >
                        {formatShortDate(notification.createdAt)}
                      </time>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="border-t border-[color:var(--line)] px-5 py-8 text-center text-sm text-[color:var(--muted)]">
              No updates yet. New assignments, quizzes and announcements will appear here.
            </p>
          )}
        </section>
      </div>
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

function dateKey(value: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(value);
}

function greeting(now: Date) {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      hourCycle: "h23",
      timeZone: TIME_ZONE,
    }).format(now),
  );
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function dayLabel(value: Date, now: Date) {
  const key = dateKey(value);
  if (key === dateKey(now)) return "Today";
  if (key === dateKey(new Date(now.getTime() + 24 * 60 * 60 * 1000))) return "Tomorrow";
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: TIME_ZONE,
  }).format(value);
}

function groupByDay(events: CalendarEvent[], now: Date) {
  const groups: { key: string; label: string; events: CalendarEvent[] }[] = [];
  for (const event of events) {
    const key = dateKey(event.startsAt);
    let group = groups.find((candidate) => candidate.key === key);
    if (!group) {
      group = { key, label: dayLabel(event.startsAt, now), events: [] };
      groups.push(group);
    }
    group.events.push(event);
  }
  return groups;
}

function formatLongDate(value: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: TIME_ZONE,
  }).format(value);
}

function formatShortDate(value: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: TIME_ZONE,
  }).format(value);
}

function formatTime(value: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: TIME_ZONE,
  }).format(value);
}
