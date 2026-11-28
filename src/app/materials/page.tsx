import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { PublishMaterialForm } from "@/app/materials/forms";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";

export default function MaterialsPage() {
  return (
    <Suspense fallback={<MaterialsLoading />}>
      <MaterialsContent />
    </Suspense>
  );
}

async function MaterialsContent() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const canManage =
    user.permissions.includes("materials.manage") ||
    user.permissions.includes("materials.manage.assigned");
  if (canManage) {
    return (
      <StaffMaterials
        userId={user.id}
        manageAll={user.permissions.includes("materials.manage")}
      />
    );
  }
  if (user.permissions.includes("materials.view.enrolled")) {
    return <StudentMaterials userId={user.id} />;
  }
  if (user.permissions.includes("materials.view.assigned")) {
    return <StaffMaterials userId={user.id} manageAll={false} canManage={false} />;
  }

  return (
    <main className="mx-auto max-w-xl px-5 py-20">
      <h1 className="text-xl font-semibold">Learning materials unavailable</h1>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        Your account does not have learning material access. Ask an
        administrator if you need this feature.
      </p>
      <BackLink />
    </main>
  );
}

async function StaffMaterials({
  userId,
  manageAll,
  canManage = true,
}: {
  userId: string;
  manageAll: boolean;
  canManage?: boolean;
}) {
  const offerings = await prisma.courseOffering.findMany({
    where: {
      course: { isActive: true },
      academicClass: { isActive: true },
      ...(manageAll ? {} : { staff: { some: { userId } } }),
    },
    select: {
      id: true,
      course: { select: { code: true, title: true } },
      academicClass: { select: { code: true } },
      academicYear: { select: { code: true } },
      semester: { select: { name: true } },
      materials: {
        select: {
          id: true,
          title: true,
          description: true,
          type: true,
          externalUrl: true,
          fileUrl: true,
          fileName: true,
          createdAt: true,
          uploadedBy: { select: { firstName: true, lastName: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      },
    },
    orderBy: [
      { academicYear: { startsAt: "desc" } },
      { course: { code: "asc" } },
    ],
  });

  return (
    <main className="mx-auto min-h-screen max-w-6xl px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
      <WorkspaceHeader subtitle="Course learning materials" />
      <div className="mt-7 grid gap-6">
        {canManage ? <PublishMaterialForm offerings={offerings} /> : null}
        <section>
          <div className="mb-4">
            <h1 className="text-xl font-semibold">Assigned course resources</h1>
            <p className="mt-1 text-sm text-slate-500">
              Resources are visible to actively enrolled students and assigned
              staff. Links open in a separate tab.
            </p>
          </div>
          {offerings.length ? (
            <div className="space-y-4">
              {offerings.map((offering) => (
                <article
                  key={offering.id}
                  className="rounded-xl border border-slate-200 bg-white p-5"
                >
                  <div>
                    <h2 className="font-semibold">
                      {offering.course.code} — {offering.course.title}
                    </h2>
                    <p className="mt-1 text-xs text-slate-500">
                      {offering.academicClass.code},{" "}
                      {offering.academicYear.code}, {offering.semester.name}
                    </p>
                  </div>
                  {offering.materials.length ? (
                    <ul className="mt-4 divide-y divide-slate-100">
                      {offering.materials.map((material) => (
                        <li key={material.id} className="py-3 first:pt-0 last:pb-0">
                          <MaterialCard material={material} />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-3 text-sm text-slate-500">
                      No materials have been published for this course yet.
                    </p>
                  )}
                  {offering.materials.length >= 100 ? (
                    <p className="mt-2 text-xs text-slate-500">
                      Showing the latest 100 resources.
                    </p>
                  ) : null}
                </article>
              ))}
            </div>
          ) : (
            <EmptyState>
              No active assigned course offerings are available.
            </EmptyState>
          )}
        </section>
      </div>
    </main>
  );
}

async function StudentMaterials({ userId }: { userId: string }) {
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
        <WorkspaceHeader subtitle="Learning materials" />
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
  const activeOfferings = enrollments.map(({ classId, academicYearId }) => ({
    classId,
    academicYearId,
  }));
  const offerings = activeOfferings.length
    ? await prisma.courseOffering.findMany({
        where: {
          OR: activeOfferings,
          course: { isActive: true },
          academicClass: { isActive: true },
        },
        select: {
          id: true,
          course: { select: { code: true, title: true } },
          academicClass: { select: { code: true } },
          academicYear: { select: { code: true } },
          semester: { select: { name: true } },
          materials: {
            select: {
              id: true,
              title: true,
              description: true,
              type: true,
              externalUrl: true,
              fileUrl: true,
              fileName: true,
              createdAt: true,
              uploadedBy: { select: { firstName: true, lastName: true } },
            },
            orderBy: { createdAt: "desc" },
            take: 100,
          },
        },
        orderBy: [
          { academicYear: { startsAt: "desc" } },
          { course: { code: "asc" } },
        ],
      })
    : [];

  return (
    <main className="mx-auto min-h-screen max-w-4xl px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
      <WorkspaceHeader subtitle={`Learning materials · ${student.studentNumber}`} />
      <section className="mt-7">
        <h1 className="text-xl font-semibold">Your course resources</h1>
        <p className="mt-1 text-sm text-slate-500">
          Materials are shown only for your active class and academic-year
          enrolments.
        </p>
        {offerings.length ? (
          <div className="mt-4 space-y-4">
            {offerings.map((offering) => (
              <article
                key={offering.id}
                className="rounded-xl border border-slate-200 bg-white p-5"
              >
                <h2 className="font-semibold">
                  {offering.course.code} — {offering.course.title}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {offering.academicClass.code}, {offering.academicYear.code},{" "}
                  {offering.semester.name}
                </p>
                {offering.materials.length ? (
                  <ul className="mt-4 divide-y divide-slate-100">
                    {offering.materials.map((material) => (
                      <li key={material.id} className="py-3 first:pt-0 last:pb-0">
                        <MaterialCard material={material} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-3 text-sm text-slate-500">
                    No materials have been published for this course yet.
                  </p>
                )}
              </article>
            ))}
          </div>
        ) : (
          <EmptyState>
            No active course offerings are available for your enrolments.
          </EmptyState>
        )}
      </section>
    </main>
  );
}

function MaterialCard({
  material,
}: {
  material: {
    id: string;
    title: string;
    description: string | null;
    type: string;
    externalUrl: string | null;
    fileUrl: string | null;
    fileName: string | null;
    createdAt: Date;
    uploadedBy: { firstName: string; lastName: string };
  };
}) {
  const resourceUrl = material.externalUrl
    ? material.externalUrl
    : material.fileUrl
      ? `/api/private-documents/material/${material.id}`
      : null;
  return (
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
      <div>
        <p className="text-sm font-semibold">{material.title}</p>
        {material.description ? (
          <p className="mt-1 whitespace-pre-wrap text-sm leading-5 text-slate-600">
            {material.description}
          </p>
        ) : null}
        <p className="mt-2 text-xs text-slate-400">
          Shared by {material.uploadedBy.firstName} {material.uploadedBy.lastName} ·{" "}
          {formatDate(material.createdAt)}
          {material.fileName ? ` · ${material.fileName}` : ""}
        </p>
      </div>
      {resourceUrl ? (
        <a
          href={resourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex w-fit shrink-0 items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-blue-800 hover:bg-blue-50"
        >
          Open resource
          <ExternalLink size={15} aria-hidden="true" />
        </a>
      ) : (
        <span className="text-xs text-slate-500">
          Resource link is unavailable.
        </span>
      )}
    </div>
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

function MaterialsLoading() {
  return (
    <main className="mx-auto max-w-4xl px-5 py-10" aria-busy="true">
      <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
      <div className="mt-8 h-48 animate-pulse rounded-xl bg-slate-100" />
      <span className="sr-only">Loading learning materials</span>
    </main>
  );
}

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("en-GH", {
    dateStyle: "medium",
    timeZone: "Africa/Accra",
  }).format(date);
}
