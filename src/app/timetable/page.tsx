import { ArrowLeft, CalendarDays, Clock3, MapPin } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";

const weekdays = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

export default function TimetablePage() {
  return (
    <Suspense fallback={<TimetableLoading />}>
      <TimetableContent />
    </Suspense>
  );
}

async function TimetableContent() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const viewAll =
    user.permissions.includes("academic.manage") ||
    user.permissions.includes("courses.manage") ||
    user.permissions.includes("attendance.view.all");
  const isStudent =
    user.roles.includes("STUDENT") &&
    user.permissions.includes("courses.view.enrolled") &&
    !viewAll;
  const canViewAssigned = user.permissions.includes("courses.view.assigned");
  if (
    !viewAll &&
    !isStudent &&
    !canViewAssigned &&
    !user.permissions.includes("attendance.view.own") &&
    !user.permissions.includes("attendance.view.assigned")
  ) {
    return <AccessUnavailable />;
  }

  const today = new Date();
  const todayStart = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()),
  );
  const tomorrow = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000);
  let enrollmentPairs: Array<{ classId: string; academicYearId: string }> = [];
  if (isStudent) {
    const student = await prisma.student.findFirst({
      where: {
        userId: user.id,
        user: {
          status: "ACTIVE",
          userRoles: { some: { role: { name: "STUDENT" } } },
        },
      },
      select: {
        enrollments: {
          where: { isActive: true },
          select: { classId: true, academicYearId: true },
        },
      },
    });
    enrollmentPairs = student?.enrollments ?? [];
  }

  const offerings = await prisma.courseOffering.findMany({
    where: {
      course: { isActive: true },
      academicClass: { isActive: true },
      semester: {
        startsAt: { lt: tomorrow },
        endsAt: { gte: todayStart },
      },
      ...(viewAll
        ? {}
        : isStudent
          ? {
              OR: enrollmentPairs.map(({ classId, academicYearId }) => ({
                classId,
                academicYearId,
              })),
            }
          : { staff: { some: { userId: user.id } } }),
    },
    select: {
      id: true,
      course: { select: { code: true, title: true } },
      academicClass: { select: { code: true, name: true } },
      academicYear: { select: { code: true } },
      semester: { select: { name: true, startsAt: true, endsAt: true } },
      meetingSlots: {
        select: {
          id: true,
          dayOfWeek: true,
          startMinute: true,
          endMinute: true,
          location: true,
        },
        orderBy: [{ dayOfWeek: "asc" }, { startMinute: "asc" }],
      },
      staff: {
        where: { user: { status: "ACTIVE" } },
        select: {
          user: { select: { firstName: true, lastName: true } },
        },
      },
    },
    orderBy: [
      { academicYear: { startsAt: "desc" } },
      { course: { code: "asc" } },
    ],
    take: 200,
  });

  const daySlots = new Map<number, Array<{
    id: string;
    startMinute: number;
    endMinute: number;
    location: string | null;
    courseCode: string;
    courseTitle: string;
    classCode: string;
    academicYear: string;
    semester: string;
    staffNames: string[];
  }>>();
  for (const offering of offerings) {
    for (const slot of offering.meetingSlots) {
      const current = daySlots.get(slot.dayOfWeek) ?? [];
      current.push({
        ...slot,
        courseCode: offering.course.code,
        courseTitle: offering.course.title,
        classCode: offering.academicClass.code,
        academicYear: offering.academicYear.code,
        semester: offering.semester.name,
        staffNames: offering.staff.map(
          ({ user: staff }) => `${staff.firstName} ${staff.lastName}`,
        ),
      });
      daySlots.set(slot.dayOfWeek, current);
    }
  }
  for (const slots of daySlots.values()) {
    slots.sort((a, b) => a.startMinute - b.startMinute);
  }
  const totalSlots = [...daySlots.values()].reduce(
    (total, slots) => total + slots.length,
    0,
  );

  return (
    <main className="workspace-page mx-auto min-h-screen max-w-5xl px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
      <Link
        href="/"
        className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        Overview
      </Link>
      <header className="mt-6 flex items-start gap-4">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#102a43] text-white">
          <CalendarDays size={22} aria-hidden="true" />
        </span>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Weekly timetable</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Recurring course meetings in the current semester. Times use Ghana
            time (GMT).
          </p>
        </div>
      </header>
      {offerings.length === 200 ? (
        <p className="mt-4 text-xs text-slate-500">
          Timetable scope is limited to 200 course offerings.
        </p>
      ) : null}
      {totalSlots ? (
        <div className="mt-7 space-y-4">
          {weekdays.map((day, index) => {
            const slots = daySlots.get(index + 1) ?? [];
            if (!slots.length) return null;
            return (
              <section key={day} aria-labelledby={`weekday-${index + 1}`}>
                <h2
                  id={`weekday-${index + 1}`}
                  className="mb-2 text-sm font-semibold text-slate-700"
                >
                  {day}
                </h2>
                <ol className="grid gap-3 md:grid-cols-2">
                  {slots.map((slot) => (
                    <li
                      key={slot.id}
                      className="rounded-xl border border-slate-200 bg-white p-4"
                    >
                      <p className="font-semibold">
                        {slot.courseCode} — {slot.courseTitle}
                      </p>
                      <p className="mt-1 text-sm text-slate-600">
                        {slot.classCode} · {slot.academicYear}, {slot.semester}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1.5">
                          <Clock3 size={14} aria-hidden="true" />
                          {formatTime(slot.startMinute)}–{formatTime(slot.endMinute)} GMT
                        </span>
                        {slot.location ? (
                          <span className="inline-flex items-center gap-1.5">
                            <MapPin size={14} aria-hidden="true" />
                            {slot.location}
                          </span>
                        ) : null}
                      </div>
                      {slot.staffNames.length ? (
                        <p className="mt-3 text-xs text-slate-500">
                          Teaching team: {slot.staffNames.join(", ")}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ol>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="mt-7 rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="font-semibold">No meetings scheduled</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            {offerings.length
              ? "There are no recurring meeting times for your current-semester courses."
              : "No current-semester course offerings are available to your account."}
          </p>
        </div>
      )}
    </main>
  );
}

function AccessUnavailable() {
  return (
    <main className="mx-auto max-w-xl px-5 py-20">
      <h1 className="text-xl font-semibold">Timetable unavailable</h1>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        Your account does not have access to course timetable information.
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

function formatTime(minute: number) {
  const hours = Math.floor(minute / 60);
  const minutes = minute % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function TimetableLoading() {
  return (
    <main className="mx-auto max-w-5xl px-5 py-10" aria-busy="true">
      <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
      <div className="mt-8 space-y-3">
        <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
        <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
      </div>
    </main>
  );
}
