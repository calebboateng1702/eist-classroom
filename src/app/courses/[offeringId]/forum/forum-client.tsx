"use client";

import { useActionState, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Search, Send } from "lucide-react";
import {
  createForumReply,
  createForumTopic,
  moderateCourseForumItem,
  sendCourseChatMessage,
  type CourseForumActionState,
} from "@/app/courses/[offeringId]/forum/actions";

type ForumAuthor = {
  firstName: string;
  lastName: string;
};

type ForumReply = {
  id: string;
  authorId: string;
  body: string;
  createdAt: string;
  author: ForumAuthor;
};

type ForumTopic = {
  id: string;
  authorId: string;
  title: string;
  body: string;
  isLocked: boolean;
  createdAt: string;
  author: ForumAuthor;
  replies: ForumReply[];
};

type ChatMessage = {
  id: string;
  authorId: string;
  body: string;
  createdAt: string;
  author: ForumAuthor;
};

export function CourseForum({
  courseOfferingId,
  currentUserId,
  canModerate,
  focusedTopicId,
  topics,
  initialChatMessages,
}: {
  courseOfferingId: string;
  currentUserId: string;
  canModerate: boolean;
  focusedTopicId: string | null;
  topics: ForumTopic[];
  initialChatMessages: ChatMessage[];
}) {
  const [activeTab, setActiveTab] = useState<"discussions" | "chat">("discussions");
  return (
    <section className="mt-6">
      <div className="flex gap-2 border-b border-slate-200" role="tablist" aria-label="Course forum sections">
        <button
          type="button"
          id="forum-discussions-tab"
          role="tab"
          aria-selected={activeTab === "discussions"}
          aria-controls="forum-discussions-panel"
          onClick={() => setActiveTab("discussions")}
          className={`border-b-2 px-4 py-3 text-sm font-semibold ${activeTab === "discussions" ? "border-[#006b3f] text-[#006b3f]" : "border-transparent text-slate-500 hover:text-slate-800"}`}
        >
          Discussions
        </button>
        <button
          type="button"
          id="forum-chat-tab"
          role="tab"
          aria-selected={activeTab === "chat"}
          aria-controls="forum-chat-panel"
          onClick={() => setActiveTab("chat")}
          className={`border-b-2 px-4 py-3 text-sm font-semibold ${activeTab === "chat" ? "border-[#006b3f] text-[#006b3f]" : "border-transparent text-slate-500 hover:text-slate-800"}`}
        >
          Live chat
        </button>
      </div>
      {activeTab === "discussions" ? (
        <div id="forum-discussions-panel" role="tabpanel" aria-labelledby="forum-discussions-tab">
          <DiscussionBoard
            courseOfferingId={courseOfferingId}
            currentUserId={currentUserId}
            canModerate={canModerate}
            focusedTopicId={focusedTopicId}
            topics={topics}
          />
        </div>
      ) : (
        <div id="forum-chat-panel" role="tabpanel" aria-labelledby="forum-chat-tab">
          <CourseLiveChat
            courseOfferingId={courseOfferingId}
            currentUserId={currentUserId}
            canModerate={canModerate}
            initialMessages={initialChatMessages}
          />
        </div>
      )}
    </section>
  );
}

function DiscussionBoard({
  courseOfferingId,
  currentUserId,
  canModerate,
  focusedTopicId,
  topics,
}: {
  courseOfferingId: string;
  currentUserId: string;
  canModerate: boolean;
  focusedTopicId: string | null;
  topics: ForumTopic[];
}) {
  const [state, action, pending] = useActionState<CourseForumActionState, FormData>(
    createForumTopic,
    {},
  );

  return (
    <div className="grid gap-5 py-5 lg:grid-cols-[minmax(16rem,0.75fr)_minmax(0,1.5fr)]">
      <section className="h-fit rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="font-semibold text-slate-900">Start a discussion</h2>
        <p className="mt-1 text-sm leading-5 text-slate-600">
          Ask a course question or share an idea for classmates to discuss.
        </p>
        <form action={action} className="mt-4 space-y-3">
          <input type="hidden" name="courseOfferingId" value={courseOfferingId} />
          <label className="block text-sm font-medium text-slate-700">
            Title
            <input
              name="title"
              type="text"
              required
              minLength={4}
              maxLength={120}
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              placeholder="What would you like to discuss?"
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Details
            <textarea
              name="body"
              required
              minLength={3}
              maxLength={5000}
              rows={5}
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              placeholder="Add context so others can help."
            />
          </label>
          <ActionFeedback state={state} />
          <button
            type="submit"
            disabled={pending}
            className="rounded-md bg-[#006b3f] px-4 py-2 text-sm font-semibold text-white hover:bg-[#005531] disabled:opacity-60"
          >
            {pending ? "Posting..." : "Post discussion"}
          </button>
        </form>
      </section>

      <div>
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">Recent discussions</h2>
            <p className="mt-1 text-xs text-slate-500">
              {focusedTopicId ? "The discussion you were notified about." : "Latest 50 topics for this course."}
            </p>
          </div>
          {focusedTopicId ? (
            <Link href={`/courses/${courseOfferingId}/forum`} className="text-xs font-semibold text-[#006b3f] hover:underline">
              View all discussions
            </Link>
          ) : null}
        </div>
        {topics.length ? (
          <ul className="space-y-4">
            {topics.map((topic) => (
              <li key={topic.id}>
                <article className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-base font-semibold text-slate-900">{topic.title}</h3>
                      <p className="mt-1 text-xs text-slate-500">
                        {formatAuthor(topic.author)} · {formatDate(topic.createdAt)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {topic.isLocked ? (
                        <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">
                          Replies closed
                        </span>
                      ) : null}
                      {canModerate ? (
                        <ModerationButton
                          courseOfferingId={courseOfferingId}
                          kind="topic"
                          contentId={topic.id}
                          actionName={topic.isLocked ? "unlock" : "lock"}
                          label={topic.isLocked ? "Reopen" : "Close replies"}
                        />
                      ) : null}
                      {canModerate || topic.authorId === currentUserId ? (
                        <ModerationButton
                          courseOfferingId={courseOfferingId}
                          kind="topic"
                          contentId={topic.id}
                          actionName="hide"
                          label="Remove"
                        />
                      ) : null}
                    </div>
                  </div>
                  <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-slate-700">{topic.body}</p>
                  <div className="mt-5 border-t border-slate-100 pt-4">
                    <h4 className="text-sm font-semibold text-slate-800">
                      Replies <span className="font-normal text-slate-500">({topic.replies.length})</span>
                    </h4>
                    {topic.replies.length ? (
                      <ul className="mt-3 space-y-3">
                        {topic.replies.map((reply) => (
                          <li key={reply.id} className="rounded-lg bg-slate-50 p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-xs font-medium text-slate-600">
                                {formatAuthor(reply.author)} · {formatDate(reply.createdAt)}
                              </p>
                              {canModerate || reply.authorId === currentUserId ? (
                                <ModerationButton
                                  courseOfferingId={courseOfferingId}
                                  kind="reply"
                                  contentId={reply.id}
                                  actionName="hide"
                                  label="Remove"
                                />
                              ) : null}
                            </div>
                            <p className="mt-2 whitespace-pre-wrap text-sm leading-5 text-slate-700">{reply.body}</p>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-sm text-slate-500">No replies yet.</p>
                    )}
                    {topic.isLocked ? (
                      <p className="mt-4 rounded-md bg-amber-50 p-3 text-xs text-amber-900">
                        A course moderator has closed this discussion to new replies.
                      </p>
                    ) : (
                      <ReplyForm courseOfferingId={courseOfferingId} topicId={topic.id} />
                    )}
                  </div>
                </article>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-600">
            No discussions yet. Start one to help your class learn together.
          </p>
        )}
      </div>
    </div>
  );
}

function ReplyForm({
  courseOfferingId,
  topicId,
}: {
  courseOfferingId: string;
  topicId: string;
}) {
  const [state, action, pending] = useActionState<CourseForumActionState, FormData>(
    createForumReply,
    {},
  );
  return (
    <form action={action} className="mt-4 space-y-2">
      <input type="hidden" name="courseOfferingId" value={courseOfferingId} />
      <input type="hidden" name="topicId" value={topicId} />
      <label className="sr-only" htmlFor={`reply-${topicId}`}>Write a reply</label>
      <textarea
        id={`reply-${topicId}`}
        name="body"
        required
        minLength={2}
        maxLength={3000}
        rows={2}
        placeholder="Write a helpful reply..."
        className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
      />
      <ActionFeedback state={state} />
      <button
        type="submit"
        disabled={pending}
        className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
      >
        {pending ? "Posting..." : "Reply"}
      </button>
    </form>
  );
}

export function CourseLiveChat({
  courseOfferingId,
  currentUserId,
  canModerate,
  initialMessages,
  showHeader = true,
  embedded = false,
}: {
  courseOfferingId: string;
  currentUserId: string;
  canModerate: boolean;
  initialMessages: ChatMessage[];
  showHeader?: boolean;
  embedded?: boolean;
}) {
  const [messages, setMessages] = useState(initialMessages);
  const [connectionError, setConnectionError] = useState("");

  const refreshMessages = useCallback(async () => {
    const response = await fetch(`/api/courses/${courseOfferingId}/forum/chat`, {
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Chat refresh failed.");
    const received = (await response.json()) as ChatMessage[];
    setMessages((current) => {
      const unchanged =
        current.length === received.length &&
        current.every((message, index) =>
          message.id === received[index]?.id &&
          message.body === received[index]?.body &&
          message.createdAt === received[index]?.createdAt,
        );
      return unchanged ? current : received;
    });
    setConnectionError("");
  }, [courseOfferingId]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let cancelled = false;
    const poll = async () => {
      if (document.visibilityState === "visible") {
        try {
          await refreshMessages();
        } catch {
          if (!cancelled) setConnectionError("Chat is reconnecting. Your messages are still saved.");
        }
      }
      if (!cancelled) timer = setTimeout(poll, 5000);
    };
    timer = setTimeout(poll, 5000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [refreshMessages]);

  return (
    <section
      className={
        embedded
          ? "flex min-h-0 flex-1 flex-col"
          : "mx-auto mt-5 flex min-h-[32rem] max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white"
      }
    >
      {showHeader ? (
        <header className="border-b border-slate-200 px-5 py-4">
          <h2 className="font-semibold text-slate-900">Course live chat</h2>
          <p className="mt-1 text-xs text-slate-500">
            Messages refresh every 5 seconds. Please be respectful and keep messages course-related.
          </p>
        </header>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto bg-[#efeae2] px-4 py-5 sm:px-6">
        {messages.length ? (
          <ol className="space-y-2.5" role="log" aria-live="polite" aria-relevant="additions">
            {messages.map((message) => {
              const isOwnMessage = message.authorId === currentUserId;
              return (
                <li
                  key={message.id}
                  className={`flex ${isOwnMessage ? "justify-end" : "justify-start"}`}
                >
                  <article
                    className={`max-w-[88%] rounded-lg px-3 py-2 shadow-sm sm:max-w-[75%] ${
                      isOwnMessage
                        ? "rounded-tr-sm bg-[#d9fdd3]"
                        : "rounded-tl-sm bg-white"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      {!isOwnMessage ? (
                        <p className="text-xs font-semibold text-[#008069]">
                          {formatAuthor(message.author)}
                        </p>
                      ) : <span />}
                      {canModerate || isOwnMessage ? (
                        <ModerationButton
                          courseOfferingId={courseOfferingId}
                          kind="chat"
                          contentId={message.id}
                          actionName="hide"
                          label="Remove"
                        />
                      ) : null}
                    </div>
                    <p className="whitespace-pre-wrap break-words text-sm leading-5 text-[#111b21]">
                      {message.body}
                    </p>
                    <time
                      className="mt-1 block text-right text-[10px] text-[#667781]"
                      dateTime={message.createdAt}
                    >
                      {formatMessageTime(message.createdAt)}
                    </time>
                  </article>
                </li>
              );
            })}
          </ol>
        ) : (
          <div className="mx-auto mt-8 max-w-sm rounded-lg bg-[#fff9c4] px-4 py-2.5 text-center text-xs leading-5 text-[#54656f] shadow-sm">
            This is the beginning of your course conversation. Send a message to get started.
          </div>
        )}
        {connectionError ? (
          <p role="status" className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {connectionError}
          </p>
        ) : null}
      </div>
      <ChatComposer courseOfferingId={courseOfferingId} />
    </section>
  );
}

export function CourseForumInbox({
  items,
  selectedCourseOfferingId,
  currentUserId,
  initialMessages,
  hasExplicitSelection,
}: {
  items: {
    id: string;
    courseCode: string;
    courseTitle: string;
    classCode: string;
    academicYearCode: string;
    semesterName: string;
    canModerate: boolean;
    unreadCount: number;
    lastMessagePreview: string | null;
    lastMessageAt: string | null;
    lastMessageByCurrentUser: boolean;
  }[];
  selectedCourseOfferingId: string;
  currentUserId: string;
  initialMessages: ChatMessage[];
  hasExplicitSelection: boolean;
}) {
  const router = useRouter();
  const [searchTerm, setSearchTerm] = useState("");
  const selected = items.find((item) => item.id === selectedCourseOfferingId);
  const filteredItems = items.filter((item) =>
    `${item.courseCode} ${item.courseTitle} ${item.classCode}`
      .toLowerCase()
      .includes(searchTerm.trim().toLowerCase()),
  );

  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 15000);
    return () => clearInterval(timer);
  }, [router]);

  if (!selected) return null;

  return (
    <section className="mt-6 grid h-[72vh] min-h-[28rem] max-h-[50rem] overflow-hidden rounded-xl border border-[#d1d7db] bg-white shadow-sm lg:grid-cols-[22rem_minmax(0,1fr)]">
      <aside
        className={`${
          hasExplicitSelection ? "hidden" : "flex"
        } min-h-0 flex-col border-r border-[#d1d7db] bg-white lg:flex`}
      >
        <header className="flex h-[4.25rem] shrink-0 items-center justify-between bg-[#f0f2f5] px-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#dfe5e7] text-sm font-semibold text-[#54656f]">
              {items.length}
            </span>
            <div>
              <h2 className="font-semibold text-[#111b21]">Chats</h2>
              <p className="text-[11px] text-[#667781]">Course conversations</p>
            </div>
          </div>
        </header>
        <div className="shrink-0 border-b border-[#e9edef] p-2.5">
          <label className="flex h-9 items-center gap-2 rounded-lg bg-[#f0f2f5] px-3 text-[#667781]">
            <Search aria-hidden="true" size={16} />
            <span className="sr-only">Search course chats</span>
            <input
              type="search"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder="Search course chats"
              className="min-w-0 flex-1 bg-transparent text-xs text-[#111b21] outline-none placeholder:text-[#667781]"
            />
          </label>
        </div>
        <nav aria-label="Course chats" className="min-h-0 flex-1 overflow-y-auto">
          {filteredItems.length ? (
            <ul>
              {filteredItems.map((item) => (
                <li key={item.id}>
                  <Link
                    href={`/forum?course=${encodeURIComponent(item.id)}`}
                    aria-current={item.id === selected.id ? "page" : undefined}
                    className={`flex min-h-[4.5rem] items-center gap-3 border-b border-[#e9edef] px-3 py-2.5 transition hover:bg-[#f5f6f6] ${
                      item.id === selected.id ? "bg-[#f0f2f5]" : ""
                    }`}
                  >
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#d9fdd3] text-sm font-semibold text-[#008069]">
                      {item.courseCode.slice(0, 2).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium text-[#111b21]">
                          {item.courseTitle}
                        </span>
                        {item.lastMessageAt ? (
                          <time
                            className="shrink-0 text-[10px] text-[#667781]"
                            dateTime={item.lastMessageAt}
                          >
                            {formatMessageTime(item.lastMessageAt)}
                          </time>
                        ) : null}
                      </span>
                      <span className="mt-1 flex items-center justify-between gap-2">
                        <span className="truncate text-xs text-[#667781]">
                          {item.lastMessagePreview
                            ? `${item.lastMessageByCurrentUser ? "You: " : ""}${item.lastMessagePreview}`
                            : `${item.courseCode} · ${item.classCode}`}
                        </span>
                        {item.unreadCount ? (
                          <span
                            aria-label={`${item.unreadCount} unread messages`}
                            className="inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-[#25d366] px-1.5 py-0.5 text-[10px] font-bold text-white"
                          >
                            {item.unreadCount > 99 ? "99+" : item.unreadCount}
                          </span>
                        ) : null}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-8 text-center text-sm text-[#667781]">
              No courses match that search.
            </p>
          )}
        </nav>
      </aside>
      <div
        className={`${
          hasExplicitSelection ? "flex" : "hidden"
        } min-h-0 min-w-0 flex-col bg-[#efeae2] lg:flex`}
      >
        <header className="flex h-[4.25rem] shrink-0 items-center gap-3 border-b border-[#d1d7db] bg-[#f0f2f5] px-3 sm:px-5">
          <Link
            href="/forum"
            aria-label="Back to course chats"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#54656f] hover:bg-[#e6e9eb] lg:hidden"
          >
            <ArrowLeft aria-hidden="true" size={20} />
          </Link>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#d9fdd3] text-sm font-semibold text-[#008069]">
            {selected.courseCode.slice(0, 2).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold text-[#111b21]">
              {selected.courseTitle}
            </h2>
            <p className="truncate text-xs text-[#667781]">
              {selected.courseCode} · {selected.classCode} · {selected.academicYearCode} · {selected.semesterName}
            </p>
          </div>
          <Link
            href={`/courses/${selected.id}/forum`}
            className="shrink-0 rounded-lg px-3 py-2 text-xs font-semibold text-[#008069] hover:bg-[#e6e9eb]"
          >
            Discussions
          </Link>
        </header>
        <CourseLiveChat
          courseOfferingId={selected.id}
          currentUserId={currentUserId}
          canModerate={selected.canModerate}
          initialMessages={initialMessages}
          showHeader={false}
          embedded
        />
      </div>
    </section>
  );
}

function ChatComposer({ courseOfferingId }: { courseOfferingId: string }) {
  const [state, action, pending] = useActionState<CourseForumActionState, FormData>(
    sendCourseChatMessage,
    {},
  );
  return (
    <form action={action} className="shrink-0 border-t border-[#d1d7db] bg-[#f0f2f5] p-2.5 sm:px-4 sm:py-3">
      <input type="hidden" name="courseOfferingId" value={courseOfferingId} />
      <label className="sr-only" htmlFor="course-chat-message">Write a chat message</label>
      <div className="flex items-end gap-2.5">
        <textarea
          id="course-chat-message"
          name="body"
          required
          maxLength={2000}
          rows={1}
          placeholder="Type a message"
          className="min-h-11 flex-1 resize-none rounded-3xl border-0 bg-white px-4 py-3 text-sm text-[#111b21] shadow-sm outline-none placeholder:text-[#667781] focus:ring-2 focus:ring-[#00a884]/40"
        />
        <button
          type="submit"
          aria-label={pending ? "Sending message" : "Send message"}
          title={pending ? "Sending..." : "Send"}
          disabled={pending}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#00a884] text-white transition hover:bg-[#008f72] disabled:opacity-60"
        >
          <Send aria-hidden="true" size={18} />
        </button>
      </div>
      <ActionFeedback state={state} />
    </form>
  );
}

function ModerationButton({
  courseOfferingId,
  kind,
  contentId,
  actionName,
  label,
}: {
  courseOfferingId: string;
  kind: "topic" | "reply" | "chat";
  contentId: string;
  actionName: "lock" | "unlock" | "hide";
  label: string;
}) {
  const [state, action, pending] = useActionState<CourseForumActionState, FormData>(
    moderateCourseForumItem,
    {},
  );
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="courseOfferingId" value={courseOfferingId} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="contentId" value={contentId} />
      <input type="hidden" name="action" value={actionName} />
      <button
        type="submit"
        disabled={pending}
        className="text-xs font-medium text-slate-500 underline decoration-slate-300 underline-offset-2 hover:text-red-700 disabled:opacity-60"
      >
        {pending ? "Saving..." : label}
      </button>
      {state.error ? <span role="alert" className="text-xs text-red-700">{state.error}</span> : null}
    </form>
  );
}

function ActionFeedback({ state }: { state: CourseForumActionState }) {
  return (
    <>
      {state.error ? <p role="alert" className="text-sm text-red-700">{state.error}</p> : null}
      {state.success ? <p role="status" className="text-sm text-green-800">{state.success}</p> : null}
    </>
  );
}

function formatAuthor(author: ForumAuthor) {
  return `${author.firstName} ${author.lastName}`;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-GH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Accra",
  }).format(new Date(value));
}

function formatMessageTime(value: string) {
  return new Intl.DateTimeFormat("en-GH", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Africa/Accra",
  }).format(new Date(value));
}
