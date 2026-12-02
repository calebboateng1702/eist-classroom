import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CourseFeedbackForm, CourseFeedbackResponseForm } from "@/app/feedback/forms";
import { WorkspaceHeader } from "@/app/workspace-header";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";

export default function FeedbackPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#f8faf7] px-5">
          <p className="text-sm text-slate-500">Loading course feedback...</p>
        </main>
      }
    >
      <FeedbackContent />
    </Suspense>
  );
}

async function FeedbackContent() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const isStudent = user.roles.includes("STUDENT");
  const canSubmit = isStudent && user.permissions.includes("feedback.submit.own");
  const canSeeOwn = isStudent && user.permissions.includes("feedback.view.own");
  const canSeeStaff =
    user.permissions.includes("feedback.manage") ||
    user.permissions.includes("feedback.manage.assigned") ||
    user.permissions.includes("feedback.view.assigned");

  const student = canSubmit || canSeeOwn
    ? await prisma.student.findFirst({
        where: {
          userId: user.id,
          user: { status: "ACTIVE", userRoles: { some: { role: { name: "STUDENT" } } } },
        },
        select: {
          id: true,
          enrollments: {
            where: { isActive: true },
            select: { classId: true, academicYearId: true },
          },
        },
      })
    : null;

  const offerings = canSubmit && student?.enrollments.length
    ? await prisma.courseOffering.findMany({
        where: {
          OR: student.enrollments.map(({ classId, academicYearId }) => ({
            classId,
            academicYearId,
          })),
          course: { isActive: true },
          academicClass: { isActive: true },
        },
        select: {
          id: true,
          course: { select: { code: true, title: true } },
          staff: {
            where: { user: { status: "ACTIVE" } },
            select: {
              user: { select: { id: true, firstName: true, lastName: true } },
            },
          },
        },
        orderBy: [{ course: { code: "asc" } }],
        take: 200,
      })
    : [];

  const ownFeedback = canSeeOwn && student
    ? await prisma.courseFeedback.findMany({
        where: { studentId: student.id },
        select: {
          id: true,
          message: true,
          response: true,
          status: true,
          createdAt: true,
          respondedAt: true,
          recipient: { select: { firstName: true, lastName: true } },
          courseOffering: {
            select: {
              course: { select: { code: true, title: true } },
              academicYear: { select: { code: true } },
              semester: { select: { name: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      })
    : [];

  const staffFeedback = canSeeStaff
    ? await prisma.courseFeedback.findMany({
        where: {
          courseOffering: {
            course: { isActive: true },
            academicClass: { isActive: true },
            ...(user.permissions.includes("feedback.manage")
              ? {}
              : { staff: { some: { userId: user.id } } }),
          },
          ...(user.permissions.includes("feedback.manage")
            ? {}
            : {
                OR: [
                  { recipientUserId: null },
                  { recipientUserId: user.id },
                ],
              }),
        },
        select: {
          id: true,
          message: true,
          response: true,
          status: true,
          createdAt: true,
          respondedAt: true,
          student: {
            select: {
              studentNumber: true,
              user: { select: { firstName: true, lastName: true } },
            },
          },
          recipient: { select: { firstName: true, lastName: true } },
          courseOffering: {
            select: {
              course: { select: { code: true, title: true } },
              academicClass: { select: { code: true } },
              academicYear: { select: { code: true } },
              semester: { select: { name: true } },
              staff: { where: { userId: user.id }, select: { id: true } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 200,
      })
    : [];

  if (!canSubmit && !canSeeOwn && !canSeeStaff) {
    return (
      <main className="mx-auto max-w-xl px-5 py-20">
        <h1 className="text-xl font-semibold">Feedback unavailable</h1>
        <p className="mt-2 text-sm text-slate-600">Your account does not have feedback access.</p>
        <Link href="/" className="mt-5 inline-flex text-sm font-semibold text-[#006b3f]">Return to dashboard</Link>
      </main>
    );
  }

  return (
    <main className="workspace-page mx-auto min-h-screen max-w-6xl px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
      <WorkspaceHeader subtitle="Course feedback" />
      <header className="mt-7">
        <h1 className="text-2xl font-semibold">Course feedback</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
          Share feedback about an enrolled course or its teaching team. Feedback is identified, visible only to you and the authorised course staff, and is separate from grading feedback.
        </p>
      </header>

      {canSubmit ? (
        <section className="mt-7" aria-labelledby="submit-feedback-heading">
          <h2 id="submit-feedback-heading" className="mb-3 text-lg font-semibold">Share feedback</h2>
          {offerings.length ? (
            <div className="grid gap-4 lg:grid-cols-2">
              {offerings.map((offering) => (
                <article key={offering.id} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                  <h3 className="font-semibold">{offering.course.code} · {offering.course.title}</h3>
                  {offering.staff.length ? (
                    <CourseFeedbackForm
                      offering={{
                        ...offering,
                        staff: offering.staff.map(({ user: member }) => member),
                      }}
                    />
                  ) : (
                    <p className="text-sm text-slate-500">Feedback is unavailable because no active teaching staff is assigned.</p>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">No active enrolled courses are available for feedback.</p>
          )}
        </section>
      ) : null}

      {canSeeOwn ? (
        <section className="mt-8" aria-labelledby="my-feedback-heading">
          <h2 id="my-feedback-heading" className="mb-3 text-lg font-semibold">My feedback and responses</h2>
          {ownFeedback.length ? (
            <div className="space-y-3">
              {ownFeedback.map((item) => (
                <article key={item.id} className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex flex-wrap justify-between gap-2">
                    <h3 className="font-semibold">{item.courseOffering.course.code} · {item.courseOffering.course.title}</h3>
                    <span className="text-xs text-slate-500">{item.status.toLowerCase()}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{item.courseOffering.academicYear.code} · {item.courseOffering.semester.name} · {formatDate(item.createdAt)}</p>
                  <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{item.message}</p>
                  {item.response ? (
                    <div className="mt-4 rounded-lg bg-[#eff8f2] p-3">
                      <p className="text-xs font-semibold text-[#005531]">
                        Response{item.recipient ? ` · ${item.recipient.firstName} ${item.recipient.lastName}` : ""}
                      </p>
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{item.response}</p>
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          ) : (
            <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">You haven’t submitted any feedback yet.</p>
          )}
        </section>
      ) : null}

      {canSeeStaff ? (
        <section className="mt-8" aria-labelledby="staff-feedback-heading">
          <h2 id="staff-feedback-heading" className="mb-3 text-lg font-semibold">Feedback for your course scope</h2>
          {staffFeedback.length ? (
            <div className="space-y-3">
              {staffFeedback.map((item) => {
                const canRespond = canRespondToItem(user, item.courseOffering.staff.length > 0) && item.status === "OPEN";
                return (
                  <article key={item.id} className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="flex flex-wrap justify-between gap-2">
                      <h3 className="font-semibold">{item.courseOffering.course.code} · {item.courseOffering.course.title}</h3>
                      <span className="text-xs text-slate-500">{item.status.toLowerCase()}</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {item.courseOffering.academicClass.code} · {item.courseOffering.academicYear.code} · {item.courseOffering.semester.name}
                      {" · "}{item.student.user.firstName} {item.student.user.lastName} ({item.student.studentNumber})
                      {item.recipient ? ` · addressed to ${item.recipient.firstName} ${item.recipient.lastName}` : ""}
                    </p>
                    <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{item.message}</p>
                    {item.response ? (
                      <div className="mt-4 rounded-lg bg-slate-50 p-3">
                        <p className="text-xs font-semibold text-slate-600">Your response</p>
                        <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{item.response}</p>
                      </div>
                    ) : null}
                    {canRespond ? <CourseFeedbackResponseForm feedbackId={item.id} /> : null}
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">No feedback is available in your course scope.</p>
          )}
        </section>
      ) : null}
    </main>
  );
}

function canRespondToItem(
  user: { permissions: string[] },
  assignedToOffering: boolean,
) {
  return (
    user.permissions.includes("feedback.manage") ||
    (user.permissions.includes("feedback.manage.assigned") && assignedToOffering)
  );
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("en-GH", {
    dateStyle: "medium",
    timeZone: "Africa/Accra",
  }).format(value);
}
