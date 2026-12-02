import {
  Bell,
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  Megaphone,
  MessagesSquare,
  Presentation,
  MessageSquareText,
  Settings2,
  Sparkles,
  Users,
} from "lucide-react";
import Link from "next/link";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";

type WorkspaceLink = {
  href: string;
  label: string;
  permissions: string[];
  icon: typeof BookOpen;
};

const workspaceLinks: WorkspaceLink[] = [
  {
    href: "/courses",
    label: "Courses",
    permissions: ["courses.manage", "courses.view.assigned", "courses.view.enrolled"],
    icon: BookOpen,
  },
  {
    href: "/assistant",
    label: "AI Tutor",
    permissions: ["courses.manage", "courses.view.assigned", "courses.view.enrolled"],
    icon: Sparkles,
  },
  {
    href: "/assignments",
    label: "Assignments",
    permissions: [
      "assignments.manage",
      "assignments.manage.assigned",
      "assignments.submit.own",
    ],
    icon: ClipboardCheck,
  },
  {
    href: "/quizzes",
    label: "Quizzes",
    permissions: [
      "quizzes.manage",
      "quizzes.manage.assigned",
      "quizzes.take.own",
      "quizzes.results.own",
      "quizzes.results.assigned",
      "quizzes.results.all",
    ],
    icon: ClipboardCheck,
  },
  {
    href: "/presentations",
    label: "Presentations",
    permissions: [
      "presentations.manage",
      "presentations.manage.assigned",
      "presentations.view.assigned",
      "presentations.view.enrolled",
      "presentations.submit.own",
      "presentations.grade.assigned",
      "presentations.results.own",
    ],
    icon: Presentation,
  },
  {
    href: "/attendance",
    label: "Attendance",
    permissions: [
      "attendance.manage",
      "attendance.record",
      "attendance.view.all",
      "attendance.view.assigned",
      "attendance.view.own",
    ],
    icon: CalendarDays,
  },
  {
    href: "/calendar",
    label: "Calendar",
    permissions: [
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
      "presentations.manage",
      "presentations.manage.assigned",
      "presentations.view.assigned",
      "presentations.view.enrolled",
      "presentations.submit.own",
      "presentations.grade.assigned",
      "presentations.results.own",
    ],
    icon: CalendarDays,
  },
  {
    href: "/timetable",
    label: "Timetable",
    permissions: [
      "academic.manage",
      "courses.manage",
      "courses.view.assigned",
      "courses.view.enrolled",
      "attendance.view.all",
      "attendance.view.assigned",
      "attendance.view.own",
    ],
    icon: CalendarDays,
  },
  {
    href: "/materials",
    label: "Materials",
    permissions: [
      "materials.manage",
      "materials.manage.assigned",
      "materials.view.assigned",
      "materials.view.enrolled",
    ],
    icon: FileText,
  },
  {
    href: "/announcements",
    label: "Announcements",
    permissions: [
      "announcements.manage",
      "announcements.manage.assigned",
      "announcements.view.targeted",
    ],
    icon: Megaphone,
  },
  {
    href: "/reports",
    label: "Reports",
    permissions: ["reports.view.all", "reports.view.assigned", "reports.view.own"],
    icon: ClipboardCheck,
  },
  {
    href: "/analytics",
    label: "Analytics",
    permissions: ["analytics.view.all", "analytics.view.assigned", "analytics.view.own"],
    icon: ClipboardCheck,
  },
  {
    href: "/feedback",
    label: "Feedback",
    permissions: [
      "feedback.manage",
      "feedback.manage.assigned",
      "feedback.submit.own",
      "feedback.view.assigned",
      "feedback.view.own",
    ],
    icon: MessageSquareText,
  },
  {
    href: "/notifications",
    label: "Notifications",
    permissions: [],
    icon: Bell,
  },
  {
    href: "/admin/academics",
    label: "Academic setup",
    permissions: ["academic.manage"],
    icon: Settings2,
  },
  {
    href: "/admin/users",
    label: "User accounts",
    permissions: ["users.manage"],
    icon: Users,
  },
  {
    href: "/settings",
    label: "Settings",
    permissions: [],
    icon: Settings2,
  },
];

export async function WorkspaceHeader({ subtitle }: { subtitle: string }) {
  const user = await getCurrentUser();
  const permissions = new Set(user?.permissions ?? []);
  const canViewForum = [
    "courses.manage",
    "courses.view.assigned",
    "courses.view.enrolled",
  ].some((permission) => permissions.has(permission));
  const unreadNotificationCount = user
    ? await prisma.notification.count({ where: { userId: user.id, readAt: null } })
    : 0;
  const visibleLinks = workspaceLinks.filter((item) =>
    item.permissions.length === 0 ||
    item.permissions.some((permission) => permissions.has(permission)),
  );

  return (
    <header className="workspace-header">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.14em] text-[#006b3f]"
          >
            <LayoutDashboard size={14} aria-hidden="true" />
            EIST CLASSROOM
          </Link>
          <p className="mt-1 truncate text-sm font-medium text-slate-600">
            {subtitle}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {canViewForum ? (
            <Link
              href="/forum"
              className="inline-flex items-center gap-2 rounded-xl bg-[#006b3f] px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#005531] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#006b3f]"
            >
              <MessagesSquare size={16} aria-hidden="true" />
              Forum
            </Link>
          ) : null}
          <Link
            href="/"
            className="shrink-0 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 transition hover:border-blue-200 hover:bg-blue-50 hover:text-[#006b3f]"
          >
            Overview
          </Link>
        </div>
      </div>
      {visibleLinks.length ? (
        <nav
          aria-label="Workspace navigation"
          className="workspace-navigation -mx-1 flex gap-1 overflow-x-auto pt-3"
        >
          {visibleLinks.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="inline-flex shrink-0 items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-blue-50 hover:text-[#006b3f]"
            >
              <Icon size={15} aria-hidden="true" />
              {label}
              {href === "/notifications" && unreadNotificationCount > 0 ? (
                <span
                  aria-label={`${unreadNotificationCount} unread notifications`}
                  className="inline-flex min-w-4 items-center justify-center rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-800"
                >
                  {unreadNotificationCount > 99 ? "99+" : unreadNotificationCount}
                </span>
              ) : null}
            </Link>
          ))}
        </nav>
      ) : null}
    </header>
  );
}
