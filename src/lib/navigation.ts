/**
 * Single source of truth for workspace navigation. Both the desktop sidebar and
 * the mobile drawer are built from this list, filtered by the user's
 * permissions. An empty permissions list means every signed-in user sees it.
 */
export type NavGroup = "Learn" | "Schedule" | "Communicate" | "Insights" | "Administration";

export type NavIconKey =
  | "dashboard" | "courses" | "tutor" | "assignments" | "quizzes" | "presentations"
  | "materials" | "forum" | "attendance" | "calendar" | "timetable" | "announcements"
  | "feedback" | "notifications" | "reports" | "analytics" | "academics" | "users"
  | "settings";

export type NavItem = {
  href: string;
  label: string;
  group: NavGroup;
  icon: NavIconKey;
  permissions: string[];
};

export const navGroups: NavGroup[] = ["Learn", "Schedule", "Communicate", "Insights", "Administration"];

export const navItems: NavItem[] = [
  {
    href: "/courses",
    label: "Courses",
    group: "Learn",
    icon: "courses",
    permissions: ["courses.manage", "courses.view.assigned", "courses.view.enrolled"],
  },
  {
    href: "/assistant",
    label: "AI Tutor",
    group: "Learn",
    icon: "tutor",
    permissions: ["courses.manage", "courses.view.assigned", "courses.view.enrolled"],
  },
  {
    href: "/assignments",
    label: "Assignments",
    group: "Learn",
    icon: "assignments",
    permissions: [
      "assignments.manage",
      "assignments.manage.assigned",
      "assignments.submit.own",
    ],
  },
  {
    href: "/quizzes",
    label: "Quizzes",
    group: "Learn",
    icon: "quizzes",
    permissions: [
      "quizzes.manage",
      "quizzes.manage.assigned",
      "quizzes.take.own",
      "quizzes.results.own",
      "quizzes.results.assigned",
      "quizzes.results.all",
    ],
  },
  {
    href: "/presentations",
    label: "Presentations",
    group: "Learn",
    icon: "presentations",
    permissions: [
      "presentations.manage",
      "presentations.manage.assigned",
      "presentations.view.assigned",
      "presentations.view.enrolled",
      "presentations.submit.own",
      "presentations.grade.assigned",
      "presentations.results.own",
    ],
  },
  {
    href: "/materials",
    label: "Learning materials",
    group: "Learn",
    icon: "materials",
    permissions: [
      "materials.manage",
      "materials.manage.assigned",
      "materials.view.assigned",
      "materials.view.enrolled",
    ],
  },
  {
    href: "/forum",
    label: "Discussion forum",
    group: "Learn",
    icon: "forum",
    permissions: ["courses.manage", "courses.view.assigned", "courses.view.enrolled"],
  },
  {
    href: "/attendance",
    label: "Attendance",
    group: "Schedule",
    icon: "attendance",
    permissions: [
      "attendance.manage",
      "attendance.record",
      "attendance.view.all",
      "attendance.view.assigned",
      "attendance.view.own",
    ],
  },
  {
    href: "/calendar",
    label: "Calendar",
    group: "Schedule",
    icon: "calendar",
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
  },
  {
    href: "/timetable",
    label: "Timetable",
    group: "Schedule",
    icon: "timetable",
    permissions: [
      "academic.manage",
      "courses.manage",
      "courses.view.assigned",
      "courses.view.enrolled",
      "attendance.view.all",
      "attendance.view.assigned",
      "attendance.view.own",
    ],
  },
  {
    href: "/announcements",
    label: "Announcements",
    group: "Communicate",
    icon: "announcements",
    permissions: [
      "announcements.manage",
      "announcements.manage.assigned",
      "announcements.view.targeted",
    ],
  },
  {
    href: "/feedback",
    label: "Course feedback",
    group: "Communicate",
    icon: "feedback",
    permissions: [
      "feedback.manage",
      "feedback.manage.assigned",
      "feedback.submit.own",
      "feedback.view.assigned",
      "feedback.view.own",
    ],
  },
  {
    href: "/notifications",
    label: "Notifications",
    group: "Communicate",
    icon: "notifications",
    permissions: [],
  },
  {
    href: "/reports",
    label: "Reports",
    group: "Insights",
    icon: "reports",
    permissions: ["reports.view.all", "reports.view.assigned", "reports.view.own"],
  },
  {
    href: "/analytics",
    label: "Analytics",
    group: "Insights",
    icon: "analytics",
    permissions: ["analytics.view.all", "analytics.view.assigned", "analytics.view.own"],
  },
  {
    href: "/admin/academics",
    label: "Academic setup",
    group: "Administration",
    icon: "academics",
    permissions: ["academic.manage"],
  },
  {
    href: "/admin/users",
    label: "User accounts",
    group: "Administration",
    icon: "users",
    permissions: ["users.manage"],
  },
];

export function visibleNavItems(permissions: ReadonlySet<string>) {
  return navItems.filter(
    (item) =>
      item.permissions.length === 0 ||
      item.permissions.some((permission) => permissions.has(permission)),
  );
}
