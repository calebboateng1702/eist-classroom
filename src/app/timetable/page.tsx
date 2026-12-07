import { CalendarDays, Clock3, MapPin, Users } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { WorkspaceHeader } from "@/app/workspace-header";
import { PageSkeleton } from "@/components/ui/workspace-skeleton";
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
  if (!user) redirect("/login");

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

  type TimetableSlot = {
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
  };

  const daySlots = new Map<number, TimetableSlot[]>();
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
  const scheduledDays = weekdays.filter((_, index) =>
    (daySlots.get(index + 1) ?? []).length,
  ).length;
  const uniqueCourses = new Set(
    offerings.filter((offering) => offering.meetingSlots.length).map((offering) => offering.id),
  ).size;

  return (
    <>
      <WorkspaceHeader subtitle="Weekly timetable" />
      <main className="workspace-page">
        <div className="mx-auto max-w-[100rem]">
          <section className="flex flex-col justify-between gap-5 border-b border-[var(--line)] pb-6 sm:flex-row sm:items-end">
            <div>
              <div className="mb-2 inline-flex items-center gap-2 text-sm font-semibold text-[var(--brand)]">
                <CalendarDays size={17} aria-hidden="true" />
                Academic schedule
              </div>
              <h1>Weekly timetable</h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
                Your recurring course meetings for the current semester. All
                times are shown in Ghana time (GMT).
              </p>
            </div>
            <Link
              href="/calendar"
              className="inline-flex w-fit items-center gap-2 rounded-lg border border-[var(--line-strong)] bg-white px-4 py-2.5 text-sm font-semibold text-[var(--brand-deep)] hover:bg-[#f8faf7]"
            >
              <CalendarDays size={16} aria-hidden="true" />
              Open calendar
            </Link>
          </section>

          <section
            aria-label="Timetable summary"
            className="mt-6 grid gap-3 sm:grid-cols-3"
          >
            <SummaryCard
              icon={<CalendarDays size={18} aria-hidden="true" />}
              label="Scheduled days"
              value={String(scheduledDays)}
              detail="Days with at least one class"
            />
            <SummaryCard
              icon={<Clock3 size={18} aria-hidden="true" />}
              label="Weekly meetings"
              value={String(totalSlots)}
              detail="Recurring class sessions"
            />
            <SummaryCard
              icon={<Users size={18} aria-hidden="true" />}
              label="Courses scheduled"
              value={String(uniqueCourses)}
              detail="Current-semester offerings"
            />
          </section>

          {offerings.length === 200 ? (
            <p className="mt-4 text-xs text-[var(--muted)]">
              Timetable scope is limited to 200 course offerings.
            </p>
          ) : null}

          {totalSlots ? (
            <section className="mt-7" aria-label="Weekly class schedule">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-semibold">Your week at a glance</h2>
                  <p className="mt-1 text-sm text-[var(--muted)]">
                    Select a day&apos;s course details to review its time,
                    venue and teaching team.
                  </p>
                </div>
                <span className="rounded-full bg-[var(--brand-tint)] px-3 py-1 text-xs font-semibold text-[var(--brand-deep)]">
                  {totalSlots} {totalSlots === 1 ? "meeting" : "meetings"} per week
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                {weekdays.map((day, index) => {
                  const slots = daySlots.get(index + 1) ?? [];
                  return (
                    <section
                      key={day}
                      aria-labelledby={`weekday-${index + 1}`}
                      className="min-w-0 self-start overflow-hidden rounded-xl border border-[var(--line)] bg-white shadow-[0_1px_2px_rgb(20_33_26/4%)]"
                    >
                      <header className="flex items-center justify-between gap-2 border-b border-[var(--line)] bg-[#f8faf7] px-4 py-3">
                        <h3
                          id={`weekday-${index + 1}`}
                          className="text-sm font-bold text-[var(--ink)]"
                        >
                          {day}
                        </h3>
                        <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-[var(--muted)] ring-1 ring-inset ring-[var(--line)]">
                          {slots.length}
                        </span>
                      </header>

                      {slots.length ? (
                        <ol className="space-y-3 p-3">
                          {slots.map((slot) => (
                            <li
                              key={slot.id}
                              className="rounded-lg border border-[#e6ece6] bg-[#fcfdfb] p-3"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="rounded-md bg-[var(--brand-tint)] px-2 py-1 text-[11px] font-bold text-[var(--brand-deep)]">
                                  {slot.courseCode}
                                </span>
                                <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold tabular-nums text-[var(--brand-deep)]">
                                  <Clock3 size={12} aria-hidden="true" />
                                  {formatTime(slot.startMinute)}–{formatTime(slot.endMinute)}
                                </span>
                              </div>
                              <h4 className="mt-2 text-sm font-semibold leading-5 text-[var(--ink)]">
                                {slot.courseTitle}
                              </h4>
                              <p className="mt-1 text-xs text-[var(--muted)]">
                                {slot.classCode} · {slot.academicYear} · {slot.semester}
                              </p>
                              {slot.location ? (
                                <p className="mt-3 flex items-start gap-1.5 text-xs text-[var(--muted)]">
                                  <MapPin size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                                  <span>{slot.location}</span>
                                </p>
                              ) : null}
                              {slot.staffNames.length ? (
                                <p className="mt-2 border-t border-[#edf1ed] pt-2 text-[11px] leading-4 text-[var(--muted)]">
                                  Teaching team: {slot.staffNames.join(", ")}
                                </p>
                              ) : null}
                            </li>
                          ))}
                        </ol>
                      ) : (
                        <div className="flex min-h-16 items-center justify-center px-4 py-4 text-center">
                          <p className="text-xs text-[var(--muted)]">No classes scheduled</p>
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            </section>
          ) : (
            <section className="mt-7 rounded-xl border border-[var(--line)] bg-white px-5 py-8 text-center">
              <span className="mx-auto flex size-11 items-center justify-center rounded-full bg-[var(--brand-tint)] text-[var(--brand)]">
                <CalendarDays size={21} aria-hidden="true" />
              </span>
              <h2 className="mt-3 text-base font-semibold">No meetings scheduled</h2>
              <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-[var(--muted)]">
                {offerings.length
                  ? "There are no recurring meeting times for your current-semester courses."
                  : "No current-semester course offerings are available to your account."}
              </p>
            </section>
          )}
        </div>
      </main>
    </>
  );
}

function SummaryCard({
  icon,
  label,
  value,
  detail,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <article className="flex min-w-0 items-center gap-3 rounded-xl border border-[var(--line)] bg-white p-4 shadow-[0_1px_2px_rgb(20_33_26/4%)]">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-tint)] text-[var(--brand)]">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-xs font-medium text-[var(--muted)]">{label}</p>
        <p className="mt-0.5 text-xl font-bold leading-6 tabular-nums text-[var(--ink)]">
          {value}
        </p>
        <p className="mt-0.5 text-[11px] text-[var(--muted)]">{detail}</p>
      </div>
    </article>
  );
}

function AccessUnavailable() {
  return (
    <>
      <WorkspaceHeader subtitle="Weekly timetable" />
      <main className="workspace-page">
        <section className="max-w-xl rounded-xl border border-[var(--line)] bg-white p-6">
          <h1>Timetable unavailable</h1>
          <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
            Your account does not have access to course timetable information.
          </p>
          <Link
            href="/"
            className="mt-5 inline-flex rounded-lg border border-[var(--line-strong)] px-3 py-2 text-sm font-medium text-[var(--brand-deep)] hover:bg-white"
          >
            Return to dashboard
          </Link>
        </section>
      </main>
    </>
  );
}

function formatTime(minute: number) {
  const hours = Math.floor(minute / 60);
  const minutes = minute % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function TimetableLoading() {
  return <PageSkeleton rows={5} />;
}
