import { Download } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import {
  AttendanceSessionControls,
  CreateAttendanceForm,
  ManualAttendanceForm,
} from "@/app/attendance/forms";
import { QrCheckIn } from "@/app/attendance/qr-check-in";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import { WorkspaceHeader as WorkspaceNavigationHeader } from "@/app/workspace-header";
import { PageSkeleton } from "@/components/ui/workspace-skeleton";

type Offering = {
  id: string;
  course: { code: string; title: string };
  academicClass: { id: string; code: string; name: string };
  academicYear: { id: string; code: string };
  semester: { name: string };
};

type AttendanceSession = {
  id: string;
  courseOfferingId: string;
  classId: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  isOpen: boolean;
  courseOffering: {
    academicYearId: string;
    course: { code: string; title: string };
    academicClass: { code: string; name: string };
    academicYear: { code: string };
    semester: { name: string };
  };
  records: Array<{
    id: string;
    studentId: string;
    status: string;
    method: string;
    markedAt: Date;
    overrideReason: string | null;
    student: {
      studentNumber: string;
      user: { firstName: string; lastName: string };
    };
  }>;
};

export default function AttendancePage() {
  return (
    <Suspense fallback={<AttendanceLoading />}>
      <AttendanceContent />
    </Suspense>
  );
}

async function AttendanceContent() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  const canManage = user.permissions.includes("attendance.manage");
  const canRecord = user.permissions.includes("attendance.record");
  const canViewOwn = user.permissions.includes("attendance.view.own");

  if (!canManage && !canRecord && !canViewOwn) {
    return <AccessUnavailable />;
  }

  if (canManage || canRecord) {
    return <StaffAttendance userId={user.id} canManage={canManage} />;
  }

  return <StudentAttendance userId={user.id} />;
}

async function StaffAttendance({
  userId,
  canManage,
}: {
  userId: string;
  canManage: boolean;
}) {
  const now = new Date();
  const offerings = (await prisma.courseOffering.findMany({
    where: {
      course: { isActive: true },
      academicClass: { isActive: true },
      ...(canManage ? {} : { staff: { some: { userId } } }),
    },
    select: {
      id: true,
      course: { select: { code: true, title: true } },
      academicClass: { select: { id: true, code: true, name: true } },
      academicYear: { select: { id: true, code: true } },
      semester: { select: { name: true } },
    },
    orderBy: [
      { academicYear: { startsAt: "desc" } },
      { course: { code: "asc" } },
    ],
  })) as Offering[];

  const offeringIds = offerings.map(({ id }) => id);
  const sessions = (offeringIds.length
    ? await prisma.attendanceSession.findMany({
        where: {
          courseOfferingId: { in: offeringIds },
          OR: [
            { isOpen: true },
            { endsAt: { gte: new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000) } },
          ],
        },
        select: {
          id: true,
          courseOfferingId: true,
          classId: true,
          title: true,
          startsAt: true,
          endsAt: true,
          isOpen: true,
          courseOffering: {
            select: {
              academicYearId: true,
              course: { select: { code: true, title: true } },
              academicClass: { select: { code: true, name: true } },
              academicYear: { select: { code: true } },
              semester: { select: { name: true } },
            },
          },
          records: {
            select: {
              id: true,
              studentId: true,
              status: true,
              method: true,
              markedAt: true,
              overrideReason: true,
              student: {
                select: {
                  studentNumber: true,
                  user: { select: { firstName: true, lastName: true } },
                },
              },
            },
          },
        },
        orderBy: [{ startsAt: "desc" }],
        take: 20,
      })
    : []) as AttendanceSession[];

  const qrRecordIds = sessions
      .flatMap((session) =>
        session.records
          .filter((record) => record.method === "QR_CODE")
          .map(({ id }) => id),
      )
      .slice(0, 5000);
  const qrAuditEntries = qrRecordIds.length
      ? await prisma.auditLog.findMany({
          where: {
            action: "ATTENDANCE_QR_CHECK_IN",
            entityType: "AttendanceRecord",
            entityId: { in: qrRecordIds },
          },
          select: {
            entityId: true,
            ipAddress: true,
            metadata: true,
            createdAt: true,
          },
          orderBy: { createdAt: "desc" },
          take: 5000,
        })
      : [];
  const qrAuditByRecord = new Map(
      qrAuditEntries.flatMap((entry) =>
        entry.entityId ? [[entry.entityId, entry] as const] : [],
      ),
  );

  const enrollmentPairs = [
    ...new Map(
      sessions.map((session) => [
        `${session.classId}:${session.courseOffering.academicYearId}`,
        {
          classId: session.classId,
          academicYearId: session.courseOffering.academicYearId,
        },
      ]),
    ).values(),
  ];

  const enrollments = enrollmentPairs.length
    ? await prisma.classEnrollment.findMany({
        where: {
          isActive: true,
          OR: enrollmentPairs,
          student: {
            user: {
              status: "ACTIVE",
              userRoles: { some: { role: { name: "STUDENT" } } },
            },
          },
        },
        select: {
          classId: true,
          academicYearId: true,
          student: {
            select: {
              id: true,
              studentNumber: true,
              user: { select: { firstName: true, lastName: true } },
            },
          },
        },
        orderBy: [
          { student: { user: { lastName: "asc" } } },
          { student: { studentNumber: "asc" } },
        ],
        take: 3000,
      })
    : [];

  const recordsBySession = new Map(
    sessions.map((session) => [
      session.id,
      new Map(session.records.map((record) => [record.studentId, record])),
    ]),
  );

  const openSessions = sessions.filter((session) => session.isOpen).length;
  const recordedCheckIns = sessions.reduce(
    (total, session) => total + session.records.length,
    0,
  );

  return (
    <>
      <WorkspaceHeader subtitle="Attendance management" />
      <main className="workspace-page">
        <div className="mx-auto max-w-[100rem]">
          <section className="border-b border-[var(--line)] pb-6">
            <p className="mb-2 text-sm font-semibold text-[var(--brand)]">Class participation</p>
            <h1>Attendance management</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
              Create attendance sessions, monitor student check-ins and maintain an auditable class register.
            </p>
          </section>

          <section aria-label="Attendance overview" className="mt-6 grid gap-3 sm:grid-cols-3">
            <AttendanceSummary label="Recent sessions" value={String(sessions.length)} detail="Open and last 14 days" />
            <AttendanceSummary label="Open sessions" value={String(openSessions)} detail="Currently accepting check-ins" />
            <AttendanceSummary label="Recorded check-ins" value={String(recordedCheckIns)} detail="Across recent sessions" />
          </section>

          <div className="mt-7 grid gap-6 2xl:grid-cols-[minmax(22rem,0.9fr)_minmax(0,1.6fr)] 2xl:items-start">
        <div id="create-session" className="min-w-0">
          <CreateAttendanceForm offerings={offerings} />
        </div>

        <section>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-xl font-semibold">Recent sessions</h1>
            <p className="mt-1 text-sm text-slate-500">
              Showing open sessions and sessions from the last 14 days. Manual
              changes require a reason and are added to the audit log.
            </p>
            </div>
            <span className="rounded-full bg-[var(--brand-tint)] px-3 py-1 text-xs font-semibold text-[var(--brand-deep)]">
              {sessions.length} {sessions.length === 1 ? "session" : "sessions"}
            </span>
          </div>
          {sessions.length ? (
            <div className="space-y-5">
              {sessions.map((session) => {
                const sessionEnrollments = enrollments.filter(
                  (enrollment) =>
                    enrollment.classId === session.classId &&
                    enrollment.academicYearId ===
                      session.courseOffering.academicYearId,
                );
                const records = recordsBySession.get(session.id);
                const qrAudit = session.records.flatMap((record) => {
                  const entry = qrAuditByRecord.get(record.id);
                  return entry ? [{ record, entry }] : [];
                });
                const distinctQrIps = new Set(
                  qrAudit
                    .map(({ entry }) => entry.ipAddress)
                    .filter((ipAddress): ipAddress is string => Boolean(ipAddress)),
                );
                const attendanceStatuses = sessionEnrollments.map(({ student }) =>
                  records?.get(student.id)?.status ?? null,
                );
                const presentCount = attendanceStatuses.filter((status) =>
                  ["PRESENT", "LATE"].includes(status ?? ""),
                ).length;
                const absentCount = attendanceStatuses.filter(
                  (status) => status === "ABSENT",
                ).length;
                const excusedCount = attendanceStatuses.filter(
                  (status) => status === "EXCUSED",
                ).length;
                const notRecordedCount = attendanceStatuses.filter(
                  (status) => status === null,
                ).length;
                const pendingCount = attendanceStatuses.filter(
                  (status) => status === "PENDING_VERIFICATION",
                ).length;
                const manualOverrideCount = attendanceStatuses.filter(
                  (status) => status === "MANUAL_OVERRIDE",
                ).length;

                return (
                  <article
                    key={session.id}
                    className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
                  >
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="font-semibold">{session.title}</h2>
                          <span
                            className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                              session.isOpen
                                ? "bg-emerald-50 text-emerald-800"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {session.isOpen ? "Open" : "Closed"}
                          </span>
                        </div>
                        <p className="mt-1 text-sm text-slate-600">
                          {session.courseOffering.course.code} —{" "}
                          {session.courseOffering.course.title}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {session.courseOffering.academicClass.code},{" "}
                          {session.courseOffering.academicYear.code},{" "}
                          {session.courseOffering.semester.name}
                        </p>
                        <p className="mt-2 text-xs text-slate-500">
                          {formatDate(session.startsAt)} –{" "}
                          {formatDate(session.endsAt)} (Ghana time, GMT)
                        </p>
                      </div>
                      <p className="text-xs text-slate-500">
                        {sessionEnrollments.length} enrolled students
                      </p>
                    </div>

                    <a
                      href={`/attendance/export?sessionId=${encodeURIComponent(session.id)}`}
                      className="mt-4 inline-flex w-fit items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Download size={15} aria-hidden="true" />
                      Export attendance register
                    </a>

                    <AttendanceSessionControls
                      sessionId={session.id}
                      isOpen={session.isOpen}
                    />

                    <section className="mt-5 rounded-xl border border-[var(--line)] bg-slate-50 p-3 sm:p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-semibold text-[var(--ink)]">Class register</h3>
                          <p className="mt-1 text-xs text-[var(--muted)]">
                            Review and record each student&apos;s attendance
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2 text-xs">
                          <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800">
                            {presentCount} present / late
                          </span>
                          <span className="rounded-full bg-rose-50 px-2.5 py-1 font-semibold text-rose-700">
                            {absentCount} absent
                          </span>
                          <span className="rounded-full bg-sky-50 px-2.5 py-1 font-semibold text-sky-800">
                            {excusedCount} excused
                          </span>
                          <span className="rounded-full bg-amber-50 px-2.5 py-1 font-semibold text-amber-800">
                            {pendingCount} pending review
                          </span>
                          <span className="rounded-full bg-violet-50 px-2.5 py-1 font-semibold text-violet-800">
                            {manualOverrideCount} manual override
                          </span>
                          <span className="rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">
                            {notRecordedCount} not recorded
                          </span>
                          <span className="rounded-full bg-white px-2.5 py-1 font-semibold text-slate-600 ring-1 ring-slate-200">
                            {sessionEnrollments.length} enrolled
                          </span>
                        </div>
                      </div>
                      {sessionEnrollments.length ? (
                        <div className="mt-3 divide-y divide-[var(--line)] overflow-hidden rounded-lg border border-[var(--line)] bg-white">
                          {sessionEnrollments.map(({ student }) => {
                            const record = records?.get(student.id);

                            return (
                              <div key={student.id} className="px-3 py-2 sm:px-4">
                                <ManualAttendanceForm
                                  sessionId={session.id}
                                  student={{
                                    id: student.id,
                                    studentNumber: student.studentNumber,
                                    firstName: student.user.firstName,
                                    lastName: student.user.lastName,
                                  }}
                                  currentStatus={record?.status}
                                />
                                {record ? (
                                  <p className="pb-1 text-[11px] leading-5 text-[var(--muted)] sm:pl-1">
                                    Saved as {record.status.replaceAll("_", " ")} via{" "}
                                    {record.method.replaceAll("_", " ")} ·{" "}
                                    {formatDate(record.markedAt)}
                                    {record.overrideReason
                                      ? ` · ${record.overrideReason}`
                                      : ""}
                                  </p>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="mt-3 rounded-lg border border-dashed border-[var(--line-strong)] bg-white px-4 py-6 text-center text-sm text-[var(--muted)]">
                          No active students are enrolled in this class and academic year.
                        </p>
                      )}
                    </section>
                    {qrAudit.length ? (
                      <details className="mt-4 rounded-lg border border-amber-200 bg-amber-50/60 p-4">
                        <summary className="cursor-pointer text-sm font-semibold text-slate-800">
                          QR check-in audit · {qrAudit.length} entries ·{" "}
                          {distinctQrIps.size} distinct IPs
                        </summary>
                        <p className="mt-2 text-xs leading-5 text-slate-600">
                          Network details are indicators for review, not proof of
                          a student&apos;s location or identity.
                        </p>
                        <ul className="mt-3 divide-y divide-amber-100">
                          {qrAudit.map(({ record, entry }) => (
                            <li key={record.id} className="py-2 text-xs">
                              <p className="font-semibold text-slate-800">
                                {record.student.user.firstName}{" "}
                                {record.student.user.lastName} ·{" "}
                                {record.student.studentNumber}
                              </p>
                              <p className="mt-1 break-all text-slate-600">
                                {formatDate(entry.createdAt)} · IP{" "}
                                {entry.ipAddress ?? "unavailable from proxy"}
                              </p>
                              <p className="mt-1 break-all text-slate-500">
                                {readUserAgent(entry.metadata) ?? "User agent not recorded"}
                              </p>
                            </li>
                          ))}
                        </ul>
                      </details>
                    ) : null}
                  </article>
                );
              })}
            </div>
          ) : (
            <EmptyState>
              No attendance sessions are available for your assigned course
              offerings yet.
            </EmptyState>
          )}
        </section>
          </div>
        </div>
      </main>
    </>
  );
}

function AttendanceSummary({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <article className="rounded-xl border border-[var(--line)] bg-white p-4 shadow-[0_1px_2px_rgb(20_33_26/4%)]">
      <p className="text-xs font-medium text-[var(--muted)]">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-[var(--ink)]">{value}</p>
      <p className="mt-1 text-xs text-[var(--muted)]">{detail}</p>
    </article>
  );
}

async function StudentAttendance({ userId }: { userId: string }) {
  const now = new Date();
  const student = await prisma.student.findFirst({
    where: {
      userId,
      user: {
        status: "ACTIVE",
        userRoles: { some: { role: { name: "STUDENT" } } },
      },
    },
    select: { id: true, studentNumber: true },
  });

  if (!student) {
    return (
      <>
        <WorkspaceHeader subtitle="My attendance" />
        <main className="workspace-page">
          <div className="mx-auto max-w-[100rem]">
            <EmptyState>
              Your account does not have an active student profile. Contact your
              administrator.
            </EmptyState>
          </div>
        </main>
      </>
    );
  }

  const enrollments = await prisma.classEnrollment.findMany({
    where: { studentId: student.id, isActive: true },
    select: { classId: true, academicYearId: true },
  });
  const pairs = enrollments.map(({ classId, academicYearId }) => ({
    classId,
    academicYearId,
  }));
  const sessions = pairs.length
    ? await prisma.attendanceSession.findMany({
        where: {
          OR: pairs.map(({ classId, academicYearId }) => ({
            courseOffering: {
              is: { classId, academicYearId },
            },
          })),
          endsAt: { gte: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000) },
        },
        select: {
          id: true,
          title: true,
          startsAt: true,
          endsAt: true,
          isOpen: true,
          courseOffering: {
            select: {
              classId: true,
              academicYearId: true,
              course: { select: { code: true, title: true } },
              academicClass: { select: { code: true } },
              academicYear: { select: { code: true } },
            },
          },
          records: {
            where: { studentId: student.id },
            select: { status: true, method: true, markedAt: true },
            take: 1,
          },
        },
        orderBy: { startsAt: "desc" },
        take: 50,
      })
    : [];

  const recordedSessions = sessions.filter((session) => session.records.length > 0).length;
  const upcomingSessions = sessions.filter((session) => session.startsAt > now).length;
  const presentSessions = sessions.filter((session) =>
    ["PRESENT", "LATE"].includes(session.records[0]?.status ?? ""),
  ).length;

  return (
    <>
      <WorkspaceHeader subtitle="My attendance" />
      <main className="workspace-page">
        <div className="mx-auto max-w-[100rem]">
          <section className="border-b border-[var(--line)] pb-6">
            <p className="mb-2 text-sm font-semibold text-[var(--brand)]">Student workspace</p>
            <h1>My attendance</h1>
            <p className="mt-2 text-sm text-[var(--muted)]">
              Student number: <span className="font-semibold text-[var(--ink)]">{student.studentNumber}</span>
            </p>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--muted)]">
              Check in to your classes using your instructor&apos;s active QR code and review your recent attendance records.
            </p>
          </section>

          <section aria-label="Attendance summary" className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <AttendanceSummary label="Recent sessions" value={String(sessions.length)} detail="Sessions in the last 30 days" />
            <AttendanceSummary label="Recorded attendance" value={String(recordedSessions)} detail="Sessions with a saved record" />
            <AttendanceSummary label="Present or late" value={String(presentSessions)} detail="Recorded as present or late" />
            <AttendanceSummary label="Upcoming sessions" value={String(upcomingSessions)} detail="Scheduled to start later" />
          </section>

          <section className="mt-7 rounded-xl border border-[var(--line)] bg-white p-5 shadow-[0_1px_2px_rgb(20_33_26/4%)] sm:p-6">
            <div className="mb-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--brand)]">Class check-in</p>
              <h2 className="mt-1 text-lg font-semibold">Check in to class</h2>
              <p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--muted)]">
                Scan your instructor&apos;s active code or enter the code manually. Check-in is available only during the session time.
              </p>
            </div>
            <QrCheckIn />
          </section>

          <section className="mt-8">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">Attendance history</h2>
                <p className="mt-1 text-sm text-[var(--muted)]">
                  Your attendance activity across active enrolments
                </p>
              </div>
              <a
                href="/attendance/export"
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--line-strong)] bg-white px-3 py-2 text-xs font-semibold text-[var(--brand-deep)] hover:bg-[#f8faf7]"
              >
                <Download size={15} aria-hidden="true" />
                Export my attendance
              </a>
            </div>
            {sessions.length ? (
              <div className="mt-4 grid gap-3 xl:grid-cols-2">
                {sessions.map((session) => {
                  const record = session.records[0];
                  const statusLabel = record
                    ? record.status.replaceAll("_", " ")
                    : session.startsAt > now
                      ? "Upcoming"
                      : session.isOpen
                        ? "Not checked in"
                        : "No record";
                  const statusClass = record
                    ? "bg-emerald-50 text-emerald-800"
                    : session.startsAt > now || session.isOpen
                      ? "bg-amber-50 text-amber-800"
                      : "bg-slate-100 text-slate-600";

                  return (
                    <article
                      key={session.id}
                      className="flex min-w-0 flex-col justify-between gap-4 rounded-xl border border-[var(--line)] bg-white p-4 shadow-[0_1px_2px_rgb(20_33_26/4%)] sm:flex-row sm:items-center sm:p-5"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-[var(--ink)]">{session.title}</h3>
                          <span className="rounded-md bg-[var(--brand-tint)] px-2 py-0.5 text-[11px] font-semibold text-[var(--brand-deep)]">
                            {session.courseOffering.course.code}
                          </span>
                        </div>
                        <p className="mt-1 text-sm text-[var(--muted)]">{session.courseOffering.course.title}</p>
                        <p className="mt-1 text-xs text-[var(--muted)]">
                          {session.courseOffering.academicClass.code} · {session.courseOffering.academicYear.code}
                        </p>
                        <p className="mt-2 text-xs text-[var(--muted)]">
                          {formatDate(session.startsAt)} (Ghana time, GMT)
                        </p>
                        {record ? (
                          <p className="mt-1 text-[11px] text-[var(--muted)]">
                            Recorded {formatDate(record.markedAt)} · {record.method.replaceAll("_", " ")}
                          </p>
                        ) : null}
                      </div>
                      <span className={`w-fit shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${statusClass}`}>
                        {statusLabel}
                      </span>
                    </article>
                  );
                })}
              </div>
            ) : (
              <EmptyState>
                There are no recent attendance sessions for your active enrolments.
              </EmptyState>
            )}
          </section>
        </div>
      </main>
    </>
  );
}

function WorkspaceHeader({ subtitle }: { subtitle: string }) {
  return <WorkspaceNavigationHeader subtitle={subtitle} />;
}

function AccessUnavailable() {
  return (
    <main className="mx-auto max-w-xl px-5 py-20">
      <h1 className="text-xl font-semibold">Attendance unavailable</h1>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        Your account does not have attendance access. Ask an administrator if
        you need this feature.
      </p>
      <Link href="/" className="mt-5 inline-flex text-sm font-semibold text-blue-800">
        Return to overview
      </Link>
    </main>
  );
}

function EmptyState({ children }: { children: ReactNode }) {
  return (
    <p className="mt-3 rounded-xl border border-slate-200 bg-white px-4 py-5 text-sm text-slate-500">
      {children}
    </p>
  );
}

function AttendanceLoading() {
  return <PageSkeleton rows={5} />;
}

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("en-GH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Accra",
  }).format(date);
}

function readUserAgent(metadata: unknown) {
  if (
    typeof metadata !== "object" ||
    metadata === null ||
    Array.isArray(metadata) ||
    !("userAgent" in metadata)
  ) {
    return null;
  }
  return typeof metadata.userAgent === "string" ? metadata.userAgent : null;
}
