import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { CourseForum } from "@/app/courses/[offeringId]/forum/forum-client";
import { WorkspaceHeader } from "@/app/workspace-header";
import { getCurrentUser } from "@/lib/current-user";
import { getCourseForumAccess } from "@/lib/course-forum-access";
import { getRecentCourseChatMessages } from "@/lib/course-forum-data";
import { prisma } from "@/lib/prisma";

type ForumPageProps = {
  params: Promise<{ offeringId: string }>;
  searchParams: Promise<{ topic?: string }>;
};

export default function CourseForumPage({ params, searchParams }: ForumPageProps) {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#f8faf7] px-5">
          <p className="text-sm text-slate-500">Loading course forum...</p>
        </main>
      }
    >
      <CourseForumContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function CourseForumContent({ params, searchParams }: ForumPageProps) {
  const actor = await getCurrentUser();
  if (!actor) redirect("/login");

  const { offeringId } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(offeringId)) {
    notFound();
  }
  const access = await getCourseForumAccess(actor, offeringId);
  if (!access) notFound();

  const requestedTopicId = (await searchParams).topic;
  const focusTopic =
    requestedTopicId &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestedTopicId)
      ? requestedTopicId
      : undefined;
  const [topics, chatMessages] = await Promise.all([
    prisma.forumTopic.findMany({
      where: {
        courseOfferingId: offeringId,
        deletedAt: null,
        ...(focusTopic ? { id: focusTopic } : {}),
      },
      select: {
        id: true,
        authorId: true,
        title: true,
        body: true,
        isLocked: true,
        createdAt: true,
        author: { select: { firstName: true, lastName: true } },
        replies: {
          where: { deletedAt: null },
          select: {
            id: true,
            authorId: true,
            body: true,
            createdAt: true,
            author: { select: { firstName: true, lastName: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 50,
        },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    getRecentCourseChatMessages(offeringId),
  ]);

  return (
    <main className="workspace-page mx-auto min-h-screen max-w-6xl px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
      <WorkspaceHeader subtitle="Course forum" />
      <Link
        href={`/courses/${offeringId}`}
        className="mt-5 inline-flex text-sm font-semibold text-[#006b3f] hover:underline"
      >
        Back to course
      </Link>
      <header className="mt-4 rounded-2xl bg-[#004b2b] p-6 text-white shadow-sm sm:p-8">
        <p className="text-xs font-semibold tracking-wide text-emerald-200">
          {access.offering.course.code} · {access.offering.academicClass.code}
        </p>
        <h1 className="mt-2 text-2xl font-semibold sm:text-3xl">
          {access.offering.course.title} forum
        </h1>
        <p className="mt-2 text-sm text-emerald-100">
          {access.offering.academicYear.code} · {access.offering.semester.name}
        </p>
        <p className="mt-4 max-w-3xl text-sm leading-6 text-emerald-50">
          Ask questions, share explanations, and discuss course work. Keep posts respectful and avoid sharing personal or sensitive information.
        </p>
      </header>
      <CourseForum
        courseOfferingId={offeringId}
        currentUserId={actor.id}
        canModerate={access.canModerate}
        focusedTopicId={focusTopic ?? null}
        topics={topics.map((topic) => ({
          ...topic,
          createdAt: topic.createdAt.toISOString(),
          replies: [...topic.replies].reverse().map((reply) => ({
            ...reply,
            createdAt: reply.createdAt.toISOString(),
          })),
        }))}
        initialChatMessages={chatMessages.map((message) => ({
          ...message,
          createdAt: message.createdAt.toISOString(),
        }))}
      />
    </main>
  );
}
