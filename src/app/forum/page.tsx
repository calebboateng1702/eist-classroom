import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CourseForumInbox } from "@/app/courses/[offeringId]/forum/forum-client";
import { WorkspaceHeader } from "@/app/workspace-header";
import { getCurrentUser } from "@/lib/current-user";
import { getCourseForumInbox } from "@/lib/course-forum-inbox";
import {
  getRecentCourseChatMessages,
  markCourseForumRead,
} from "@/lib/course-forum-data";

type ForumInboxPageProps = {
  searchParams: Promise<{ course?: string }>;
};

export default function ForumInboxPage({ searchParams }: ForumInboxPageProps) {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#f8faf7] px-5">
          <p className="text-sm text-slate-500">Loading your course chats...</p>
        </main>
      }
    >
      <ForumInboxContent searchParams={searchParams} />
    </Suspense>
  );
}

async function ForumInboxContent({ searchParams }: ForumInboxPageProps) {
  const actor = await getCurrentUser();
  if (!actor) redirect("/login");

  const items = await getCourseForumInbox(actor);
  const requestedCourseId = (await searchParams).course;
  const selected = items.find((item) => item.id === requestedCourseId) ?? items[0];
  if (!selected) {
    return (
      <main className="workspace-page mx-auto min-h-screen max-w-6xl px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
        <WorkspaceHeader subtitle="Forum inbox" />
        <section className="mt-7 rounded-2xl border border-slate-200 bg-white p-8 text-center">
          <h1 className="text-xl font-semibold">No course chats yet</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Course chats appear here when you are actively enrolled in a course or assigned to teach one.
          </p>
        </section>
      </main>
    );
  }

  const messages = await getRecentCourseChatMessages(selected.id);
  await markCourseForumRead(actor.id, selected.id, messages);
  const itemsWithCurrentChatRead = items.map((item) =>
    item.id === selected.id ? { ...item, unreadCount: 0 } : item,
  );

  return (
    <main className="workspace-page mx-auto min-h-screen max-w-7xl px-5 py-8 text-slate-900 sm:px-8 sm:py-10">
      <WorkspaceHeader subtitle="Forum inbox" />
      <header className="mt-7">
        <h1 className="text-2xl font-semibold">Forum inbox</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Your course conversations in one place. New discussions and replies also appear in Notifications.
        </p>
      </header>
      <CourseForumInbox
        items={itemsWithCurrentChatRead}
        selectedCourseOfferingId={selected.id}
        currentUserId={actor.id}
        hasExplicitSelection={items.some((item) => item.id === requestedCourseId)}
        initialMessages={messages.map((message) => ({
          ...message,
          createdAt: message.createdAt.toISOString(),
        }))}
      />
    </main>
  );
}
