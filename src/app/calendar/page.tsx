import {
  Bell,
  BookOpen,
  CalendarDays,
  ClipboardList,
  Download,
  Megaphone,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import {
  canAccessCalendar,
  calendarRanges,
  getCalendarEvents,
  resolveCalendarRange,
  type CalendarEvent,
} from "@/lib/calendar-events";
import { getCurrentUser } from "@/lib/current-user";

const eventDetails: Record<
  CalendarEvent["kind"],
  { label: string; icon: LucideIcon; style: string }
> = {
  meeting: {
    label: "Weekly class",
    icon: CalendarDays,
    style: "bg-sky-50 text-sky-800",
  },
  attendance: {
    label: "Attendance session",
    icon: CalendarDays,
    style: "bg-emerald-50 text-emerald-800",
  },
  assignment: {
    label: "Assignment due",
    icon: ClipboardList,
    style: "bg-amber-50 text-amber-800",
  },
  quiz: {
    label: "Quiz availability",
    icon: BookOpen,
    style: "bg-violet-50 text-violet-800",
  },
  announcement: {
    label: "Announcement",
    icon: Megaphone,
    style: "bg-blue-50 text-blue-800",
  },
};

export default function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string }>;
}) {
  return (
    <Suspense fallback={<CalendarLoading />}>
      <CalendarContent searchParams={searchParams} />
    </Suspense>
  );
}

async function CalendarContent({
  searchParams,
}: {
  searchParams: Promise<{ range?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }
  if (!canAccessCalendar(user)) {
    return (
      <main className="mx-auto max-w-xl px-5 py-20">
        <h1 className="text-xl font-semibold">Calendar unavailable</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Your account does not have calendar access.
        </p>
        <Link
          href="/"
          className="mt-5 inline-flex rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-white"
        >
          Overview
        </Link>
      </main>
    );
  }

  const query = await searchParams;
  const range = resolveCalendarRange(query.range);
  const now = new Date();
  const from = now;
  const until = new Date(now.getTime() + range.days * 24 * 60 * 60 * 1000);
  const events = await getCalendarEvents(user, from, until);
  const groups = new Map<string, CalendarEvent[]>();
  for (const event of events) {
    const key = dayKey(event.startsAt);
    groups.set(key, [...(groups.get(key) ?? []), event]);
  }

  return (
    <main className="mx-auto min-h-screen max-w-5xl px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
      <header className="flex items-center justify-between">
        <div>
          <Link href="/" className="text-xs font-semibold tracking-wide text-[#174a7e]">
            EIST CLASSROOM
          </Link>
          <p className="mt-1 text-sm text-slate-600">Academic calendar</p>
        </div>
        <Link
          href="/"
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-white"
        >
          Overview
        </Link>
      </header>
      <section className="mt-7">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-xl font-semibold">Upcoming activity</h1>
            <p className="mt-1 text-sm leading-6 text-slate-500">
              Showing scheduled class sessions, published assessment deadlines,
              quiz availability, and announcements in the selected upcoming
              range. All dates use Ghana time.
            </p>
          </div>
          <a
            href={`/calendar/export?range=${range.id}`}
            className="inline-flex w-fit shrink-0 items-center gap-2 rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm font-semibold text-[#174a7e] hover:bg-blue-50"
          >
            <Download size={16} aria-hidden="true" />
            Download calendar
          </a>
        </div>
        <nav className="mt-4 flex flex-wrap gap-2" aria-label="Calendar date range">
          {calendarRanges.map((option) => (
            <Link
              key={option.id}
              href={`/calendar?range=${option.id}`}
              aria-current={option.id === range.id ? "page" : undefined}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                option.id === range.id
                  ? "border-[#174a7e] bg-[#174a7e] text-white"
                  : "border-slate-300 bg-white text-slate-600 hover:border-blue-300"
              }`}
            >
              {option.label}
            </Link>
          ))}
        </nav>
        {events.length ? (
          <div className="mt-5 space-y-6">
            {[...groups.entries()].map(([key, dayEvents]) => (
              <section key={key} aria-labelledby={`day-${key}`}>
                <h2
                  id={`day-${key}`}
                  className="sticky top-0 z-10 rounded-lg bg-[#f5f7fa]/95 py-2 text-sm font-semibold text-slate-700 backdrop-blur"
                >
                  {formatDay(dayEvents[0].startsAt)}
                </h2>
                <ol className="space-y-2">
                  {dayEvents.map((event) => {
                    const details = eventDetails[event.kind];
                    const Icon = details.icon;
                    return (
                      <li key={event.id}>
                        <Link
                          href={event.href}
                          className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 transition hover:border-blue-300 sm:flex-row sm:items-center"
                        >
                          <span className="w-24 shrink-0 text-sm font-semibold text-slate-700">
                            {formatTime(event.startsAt)}
                            {event.endsAt
                              ? ` – ${formatTime(event.endsAt)}`
                              : ""}
                          </span>
                          <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${details.style}`}>
                            <Icon size={17} aria-hidden="true" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold">
                              {event.title}
                            </span>
                            <span className="mt-1 block text-xs text-slate-500">
                              {event.course} · {event.description}
                            </span>
                          </span>
                          <span className={`w-fit shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium ${details.style}`}>
                            {details.label}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ol>
              </section>
            ))}
          </div>
        ) : (
          <EmptyState>
            No scheduled activity was found in this date range. Published
            assignments need due dates and quizzes need availability dates to
            appear here.
          </EmptyState>
        )}
      </section>
      <section className="mt-8 rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Bell size={16} aria-hidden="true" />
          Need to make a change?
        </h2>
        <div className="mt-3 flex flex-wrap gap-4 text-xs font-semibold text-blue-800">
          <Link href="/attendance" className="hover:underline">
            Attendance
          </Link>
          <Link href="/assignments" className="hover:underline">
            Assignments
          </Link>
          <Link href="/quizzes" className="hover:underline">
            Quizzes
          </Link>
          <Link href="/announcements" className="hover:underline">
            Announcements
          </Link>
        </div>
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

function CalendarLoading() {
  return (
    <main className="mx-auto max-w-5xl px-5 py-10" aria-busy="true">
      <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
      <div className="mt-8 space-y-3">
        <div className="h-20 animate-pulse rounded-xl bg-slate-100" />
        <div className="h-20 animate-pulse rounded-xl bg-slate-100" />
      </div>
    </main>
  );
}

function dayKey(value: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Accra",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(value);
}

function formatDay(value: Date) {
  return new Intl.DateTimeFormat("en-GH", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Africa/Accra",
  }).format(value);
}

function formatTime(value: Date) {
  return new Intl.DateTimeFormat("en-GH", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Africa/Accra",
  }).format(value);
}
