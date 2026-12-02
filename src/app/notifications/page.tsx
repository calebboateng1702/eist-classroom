import { Bell, Megaphone, MessagesSquare } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { WorkspaceHeader } from "@/app/workspace-header";
import {
  MarkAllNotificationsReadForm,
  MarkNotificationReadForm,
} from "@/app/notifications/forms";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";

export default function NotificationsPage() {
  return (
    <Suspense fallback={<NotificationsLoading />}>
      <NotificationsContent />
    </Suspense>
  );
}

async function NotificationsContent() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const [notifications, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: { userId: user.id },
      select: {
        id: true,
        type: true,
        title: true,
        message: true,
        link: true,
        readAt: true,
        createdAt: true,
        announcementId: true,
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.notification.count({
      where: { userId: user.id, readAt: null },
    }),
  ]);

  return (
    <main className="workspace-page mx-auto min-h-screen max-w-4xl px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
      <WorkspaceHeader subtitle="Your notifications" />

      <section className="mt-7">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-xl font-semibold">Notifications</h1>
            <p className="mt-1 text-sm text-slate-500">
              {unreadCount} unread
              {notifications.length === 100 ? " · Showing the latest 100" : ""}
            </p>
          </div>
          {unreadCount > 0 ? <MarkAllNotificationsReadForm /> : null}
        </div>

        {notifications.length ? (
          <ul className="mt-4 space-y-3">
            {notifications.map((notification) => (
              <li
                key={notification.id}
                className={`rounded-xl border p-5 ${
                  notification.readAt
                    ? "border-slate-200 bg-white"
                    : "border-blue-200 bg-blue-50/50"
                }`}
              >
                <article className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                  <div className="flex gap-3">
                    <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-white text-[#006b3f]">
                      {notification.type === "ANNOUNCEMENT" ? (
                        <Megaphone size={18} aria-hidden="true" />
                      ) : notification.type === "FORUM" ? (
                        <MessagesSquare size={18} aria-hidden="true" />
                      ) : (
                        <Bell size={18} aria-hidden="true" />
                      )}
                    </span>
                    <div>
                      <h2 className="text-sm font-semibold">{notification.title}</h2>
                      <p className="mt-1 whitespace-pre-wrap text-sm leading-5 text-slate-600">
                        {notification.message}
                      </p>
                      <p className="mt-2 text-xs text-slate-400">
                        {notification.type.replaceAll("_", " ")} ·{" "}
                        {formatDate(notification.createdAt)}
                      </p>
                      {notification.announcementId ? (
                        <Link
                          href="/announcements"
                          className="mt-2 inline-block text-xs font-semibold text-blue-800 underline-offset-2 hover:underline"
                        >
                          View announcement
                        </Link>
                      ) : (
                        <Link
                          href={notificationDestination(notification.type, notification.link)}
                          className="mt-2 inline-block text-xs font-semibold text-blue-800 underline-offset-2 hover:underline"
                        >
                          View related activity
                        </Link>
                      )}
                    </div>
                  </div>
                  {!notification.readAt ? (
                    <MarkNotificationReadForm notificationId={notification.id} />
                  ) : (
                    <span className="shrink-0 text-xs font-medium text-slate-400">
                      Read
                    </span>
                  )}
                </article>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState>You do not have any notifications yet.</EmptyState>
        )}
      </section>
    </main>
  );
}

function EmptyState({ children }: { children: ReactNode }) {
  return (
    <p className="mt-4 rounded-xl border border-slate-200 bg-white px-4 py-6 text-sm text-slate-500">
      {children}
    </p>
  );
}

function NotificationsLoading() {
  return (
    <main className="mx-auto max-w-4xl px-5 py-10" aria-busy="true">
      <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
      <div className="mt-8 h-24 animate-pulse rounded-xl bg-slate-100" />
    </main>
  );
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("en-GH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Accra",
  }).format(value);
}

function notificationDestination(type: string, link: string | null) {
  if (
    link?.startsWith("/") &&
    !link.startsWith("//") &&
    !link.includes("\\") &&
    !/[\u0000-\u001f]/.test(link)
  ) {
    return link;
  }
  switch (type) {
    case "FORUM":
      return "/forum";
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
    default:
      return "/notifications";
  }
}
