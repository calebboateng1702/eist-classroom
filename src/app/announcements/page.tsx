import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import {
  CreateAnnouncementForm,
  PublishAnnouncementForm,
} from "@/app/announcements/forms";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";

export default function AnnouncementsPage() {
  return (
    <Suspense fallback={<AnnouncementsLoading />}>
      <AnnouncementsContent />
    </Suspense>
  );
}

async function AnnouncementsContent() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const canManageAll = user.permissions.includes("announcements.manage");
  const canManageAssigned = user.permissions.includes("announcements.manage.assigned");
  if (canManageAll || canManageAssigned) {
    return (
      <StaffAnnouncements
        userId={user.id}
        canManageAll={canManageAll}
        canManage={true}
      />
    );
  }
  if (user.roles.includes("STUDENT") && user.permissions.includes("announcements.view.targeted")) {
    return <StudentAnnouncements userId={user.id} />;
  }
  if (user.permissions.includes("announcements.view.targeted")) {
    return (
      <StaffAnnouncements
        userId={user.id}
        canManageAll={false}
        canManage={false}
      />
    );
  }

  return (
    <main className="mx-auto max-w-xl px-5 py-20">
      <h1 className="text-xl font-semibold">Announcements unavailable</h1>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        Your account does not have announcement access. Ask an administrator if
        you need this feature.
      </p>
      <BackLink />
    </main>
  );
}

async function StaffAnnouncements({
  userId,
  canManageAll,
  canManage,
}: {
  userId: string;
  canManageAll: boolean;
  canManage: boolean;
}) {
  const offerings = await prisma.courseOffering.findMany({
    where: {
      course: { isActive: true },
      academicClass: { isActive: true },
      ...(canManageAll ? {} : { staff: { some: { userId } } }),
    },
    select: {
      id: true,
      course: { select: { code: true, title: true } },
      academicClass: { select: { code: true } },
      academicYear: { select: { code: true } },
      semester: { select: { name: true } },
    },
    orderBy: [
      { academicYear: { startsAt: "desc" } },
      { course: { code: "asc" } },
    ],
    take: 200,
  });
  const offeringIds = offerings.map(({ id }) => id);
  const announcements = await prisma.announcement.findMany({
    where: {
      ...(canManage ? {} : { status: "PUBLISHED" }),
      OR: [
        ...(offeringIds.length
          ? [{ courseOfferingId: { in: offeringIds } }]
          : []),
        ...(canManageAll ? [{ courseOfferingId: null, classId: null }] : []),
      ],
    },
    select: {
      id: true,
      title: true,
      content: true,
      status: true,
      publishedAt: true,
      createdAt: true,
      courseOffering: {
        select: {
          course: { select: { code: true, title: true } },
          academicClass: { select: { code: true } },
          academicYear: { select: { code: true } },
          semester: { select: { name: true } },
        },
      },
      createdBy: { select: { firstName: true, lastName: true } },
    },
    orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
    take: 100,
  });

  return (
    <main className="mx-auto min-h-screen max-w-5xl px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
      <WorkspaceHeader subtitle="Announcement management" />
      <div className="mt-7 grid gap-6">
        {canManage ? (
          <CreateAnnouncementForm
            offerings={offerings}
            canManageAll={canManageAll}
          />
        ) : null}
        <section>
          <h1 className="text-xl font-semibold">
            {canManage ? "Drafts and published announcements" : "Course announcements"}
          </h1>
          <p className="mt-1 text-sm leading-5 text-slate-500">
            {canManage
              ? "Drafts are private until published. Publishing creates in-app notifications for active students in the audience."
              : "Published announcements are limited to your assigned course offerings."}
          </p>
          {announcements.length ? (
            <div className="mt-4 space-y-3">
              {announcements.map((announcement) => (
                <article
                  key={announcement.id}
                  className="rounded-xl border border-slate-200 bg-white p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="font-semibold">{announcement.title}</h2>
                      <p className="mt-1 text-xs text-slate-500">
                        {announcement.courseOffering
                          ? `${announcement.courseOffering.course.code} — ${announcement.courseOffering.academicClass.code}, ${announcement.courseOffering.academicYear.code}, ${announcement.courseOffering.semester.name}`
                          : "Institution-wide"}
                        {" · "}
                        {announcement.status === "PUBLISHED"
                          ? `Published ${formatDate(announcement.publishedAt ?? announcement.createdAt)}`
                          : "Draft"}
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                        announcement.status === "PUBLISHED"
                          ? "bg-emerald-50 text-emerald-800"
                          : "bg-amber-50 text-amber-800"
                      }`}
                    >
                      {announcement.status.toLowerCase()}
                    </span>
                  </div>
                  <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-slate-700">
                    {announcement.content}
                  </p>
                  <p className="mt-3 text-xs text-slate-400">
                    Created by {announcement.createdBy.firstName}{" "}
                    {announcement.createdBy.lastName}
                  </p>
                  {canManage && announcement.status === "DRAFT" ? (
                    <PublishAnnouncementForm announcementId={announcement.id} />
                  ) : null}
                </article>
              ))}
            </div>
          ) : (
            <EmptyState>No announcements are available in your scope.</EmptyState>
          )}
          {announcements.length === 100 ? (
            <p className="mt-2 text-xs text-slate-500">
              Showing the latest 100 announcements.
            </p>
          ) : null}
        </section>
      </div>
    </main>
  );
}

async function StudentAnnouncements({ userId }: { userId: string }) {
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
      <main className="mx-auto min-h-screen max-w-4xl px-5 py-8 sm:px-8 sm:py-10">
        <WorkspaceHeader subtitle="Announcements" />
        <EmptyState>
          Your account does not have an active student profile. Contact your
          administrator.
        </EmptyState>
      </main>
    );
  }

  const enrollments = await prisma.classEnrollment.findMany({
    where: { studentId: student.id, isActive: true },
    select: { classId: true, academicYearId: true },
  });
  const offerings = enrollments.length
    ? await prisma.courseOffering.findMany({
        where: {
          OR: enrollments.map(({ classId, academicYearId }) => ({
            classId,
            academicYearId,
          })),
          course: { isActive: true },
          academicClass: { isActive: true },
        },
        select: { id: true },
      })
    : [];
  const announcements = await prisma.announcement.findMany({
    where: {
      status: "PUBLISHED",
      publishedAt: { not: null },
      OR: [
        { courseOfferingId: null, classId: null },
        ...(offerings.length
          ? [{ courseOfferingId: { in: offerings.map(({ id }) => id) } }]
          : []),
      ],
    },
    select: {
      id: true,
      title: true,
      content: true,
      publishedAt: true,
      courseOffering: {
        select: {
          course: { select: { code: true } },
          academicClass: { select: { code: true } },
          academicYear: { select: { code: true } },
        },
      },
      createdBy: { select: { firstName: true, lastName: true } },
    },
    orderBy: { publishedAt: "desc" },
    take: 100,
  });

  return (
    <main className="mx-auto min-h-screen max-w-4xl px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
      <WorkspaceHeader subtitle={`Announcements · ${student.studentNumber}`} />
      <section className="mt-7">
        <h1 className="text-xl font-semibold">Your announcements</h1>
        <p className="mt-1 text-sm text-slate-500">
          Institution-wide updates and announcements for your active course
          enrolments.
        </p>
        {announcements.length ? (
          <div className="mt-4 space-y-3">
            {announcements.map((announcement) => (
              <article
                key={announcement.id}
                className="rounded-xl border border-slate-200 bg-white p-5"
              >
                <h2 className="font-semibold">{announcement.title}</h2>
                <p className="mt-1 text-xs text-slate-500">
                  {announcement.courseOffering
                    ? `${announcement.courseOffering.course.code} — ${announcement.courseOffering.academicClass.code}, ${announcement.courseOffering.academicYear.code}`
                    : "Institution-wide"}
                  {" · "}
                  {formatDate(announcement.publishedAt ?? new Date())} ·{" "}
                  {announcement.createdBy.firstName} {announcement.createdBy.lastName}
                </p>
                <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-slate-700">
                  {announcement.content}
                </p>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState>No announcements have been published for you yet.</EmptyState>
        )}
        {announcements.length === 100 ? (
          <p className="mt-2 text-xs text-slate-500">
            Showing the latest 100 announcements.
          </p>
        ) : null}
      </section>
    </main>
  );
}

function WorkspaceHeader({ subtitle }: { subtitle: string }) {
  return (
    <header className="flex items-center justify-between">
      <div>
        <Link href="/" className="text-xs font-semibold tracking-wide text-[#174a7e]">
          EIST CLASSROOM
        </Link>
        <p className="mt-1 text-sm text-slate-600">{subtitle}</p>
      </div>
      <BackLink />
    </header>
  );
}

function BackLink() {
  return (
    <Link
      href="/"
      className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-white"
    >
      Overview
    </Link>
  );
}

function EmptyState({ children }: { children: ReactNode }) {
  return (
    <p className="mt-3 rounded-xl border border-slate-200 bg-white px-4 py-5 text-sm text-slate-500">
      {children}
    </p>
  );
}

function AnnouncementsLoading() {
  return (
    <main className="mx-auto max-w-4xl px-5 py-10" aria-busy="true">
      <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
      <div className="mt-8 h-40 animate-pulse rounded-xl bg-slate-100" />
    </main>
  );
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("en-GH", {
    dateStyle: "medium",
    timeZone: "Africa/Accra",
  }).format(value);
}
