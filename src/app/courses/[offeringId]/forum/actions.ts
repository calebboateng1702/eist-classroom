"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import { getCourseForumAccess } from "@/lib/course-forum-access";
import { getCourseForumNotificationRecipients } from "@/lib/course-forum-notifications";
import { createWorkspaceNotifications } from "@/lib/notification-delivery";
import { prisma } from "@/lib/prisma";
import { checkRateLimit, rateLimitMessage } from "@/lib/rate-limit";

export type CourseForumActionState = {
  error?: string;
  success?: string;
};

class CourseForumActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CourseForumActionError";
  }
}

const uuidSchema = z.string().uuid();
const topicSchema = z.object({
  courseOfferingId: uuidSchema,
  title: z.string().trim().min(4, "Discussion titles must be at least 4 characters.").max(120),
  body: z.string().trim().min(3, "Add a few details to your discussion.").max(5000),
});
const replySchema = z.object({
  courseOfferingId: uuidSchema,
  topicId: uuidSchema,
  body: z.string().trim().min(2, "Write a reply before submitting.").max(3000),
});
const chatSchema = z.object({
  courseOfferingId: uuidSchema,
  body: z.string().trim().min(1, "Write a message before sending.").max(2000),
});
const moderationSchema = z.object({
  courseOfferingId: uuidSchema,
  kind: z.enum(["topic", "reply", "chat"]),
  contentId: uuidSchema,
  action: z.enum(["lock", "unlock", "hide"]),
});

function formString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

async function handleAction(
  action: () => Promise<CourseForumActionState>,
): Promise<CourseForumActionState> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof CourseForumActionError) return { error: error.message };
    throw error;
  }
}

async function requireForumActor(courseOfferingId: string) {
  const actor = await getCurrentUser();
  if (!actor) throw new CourseForumActionError("Your session has expired. Sign in again.");
  const access = await getCourseForumAccess(actor, courseOfferingId);
  if (!access) {
    throw new CourseForumActionError("You do not have access to this course forum.");
  }
  return { actor, access };
}

async function enforceRateLimit(
  actorId: string,
  action: string,
  limit: number,
  windowSeconds: number,
) {
  const result = await checkRateLimit(action, actorId, { limit, windowSeconds });
  if (!result.allowed) throw new CourseForumActionError(rateLimitMessage(result.retryAfterSeconds));
}

function forumPath(courseOfferingId: string) {
  return `/courses/${courseOfferingId}/forum`;
}

function revalidateForumViews(courseOfferingId: string) {
  revalidatePath(forumPath(courseOfferingId));
  revalidatePath("/forum");
  revalidatePath("/notifications");
  revalidatePath("/");
}

export async function createForumTopic(
  _previousState: CourseForumActionState,
  formData: FormData,
): Promise<CourseForumActionState> {
  return handleAction(async () => {
    const parsed = topicSchema.safeParse({
      courseOfferingId: formString(formData, "courseOfferingId"),
      title: formString(formData, "title"),
      body: formString(formData, "body"),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? "Check your discussion and try again." };
    }

    const { actor, access } = await requireForumActor(parsed.data.courseOfferingId);
    await enforceRateLimit(actor.id, "course-forum-topic", 5, 60 * 60);
    const recipients = await getCourseForumNotificationRecipients({
      courseOfferingId: parsed.data.courseOfferingId,
      classId: access.offering.classId,
      academicYearId: access.offering.academicYearId,
      includeEnrolledStudents: true,
    });
    await prisma.$transaction(async (transaction) => {
      const topic = await transaction.forumTopic.create({
        data: {
          courseOfferingId: parsed.data.courseOfferingId,
          authorId: actor.id,
          title: parsed.data.title,
          body: parsed.data.body,
        },
      });
      await createWorkspaceNotifications(
        transaction,
        recipients.filter(({ id }) => id !== actor.id),
        {
          type: "FORUM",
          title: "New course discussion",
          message: `${actor.firstName} ${actor.lastName} started: ${parsed.data.title}`,
          link: `${forumPath(parsed.data.courseOfferingId)}?topic=${topic.id}`,
        },
      );
    });
    revalidateForumViews(parsed.data.courseOfferingId);
    return { success: "Discussion posted." };
  });
}

export async function createForumReply(
  _previousState: CourseForumActionState,
  formData: FormData,
): Promise<CourseForumActionState> {
  return handleAction(async () => {
    const parsed = replySchema.safeParse({
      courseOfferingId: formString(formData, "courseOfferingId"),
      topicId: formString(formData, "topicId"),
      body: formString(formData, "body"),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? "Check your reply and try again." };
    }

    const { actor, access } = await requireForumActor(parsed.data.courseOfferingId);
    await enforceRateLimit(actor.id, "course-forum-reply", 30, 60 * 60);
    const topic = await prisma.forumTopic.findFirst({
      where: {
        id: parsed.data.topicId,
        courseOfferingId: parsed.data.courseOfferingId,
        deletedAt: null,
      },
      select: {
        id: true,
        title: true,
        authorId: true,
        isLocked: true,
        replies: {
          where: { deletedAt: null },
          select: { authorId: true },
          orderBy: { createdAt: "desc" },
          take: 200,
        },
      },
    });
    if (!topic) throw new CourseForumActionError("This discussion is no longer available.");
    if (topic.isLocked) throw new CourseForumActionError("This discussion is closed to replies.");

    const recipients = await getCourseForumNotificationRecipients({
      courseOfferingId: parsed.data.courseOfferingId,
      classId: access.offering.classId,
      academicYearId: access.offering.academicYearId,
      includeEnrolledStudents: false,
      participantUserIds: [
        topic.authorId,
        ...topic.replies.map(({ authorId }) => authorId),
      ],
    });
    await prisma.$transaction(async (transaction) => {
      await transaction.forumReply.create({
        data: {
          topicId: topic.id,
          authorId: actor.id,
          body: parsed.data.body,
        },
      });
      await createWorkspaceNotifications(
        transaction,
        recipients.filter(({ id }) => id !== actor.id),
        {
          type: "FORUM",
          title: "New reply in course forum",
          message: `${actor.firstName} ${actor.lastName} replied: ${topic.title}`,
          link: `${forumPath(parsed.data.courseOfferingId)}?topic=${topic.id}`,
        },
      );
    });
    revalidateForumViews(parsed.data.courseOfferingId);
    return { success: "Reply posted." };
  });
}

export async function sendCourseChatMessage(
  _previousState: CourseForumActionState,
  formData: FormData,
): Promise<CourseForumActionState> {
  return handleAction(async () => {
    const parsed = chatSchema.safeParse({
      courseOfferingId: formString(formData, "courseOfferingId"),
      body: formString(formData, "body"),
    });
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? "Check your message and try again." };
    }

    const { actor } = await requireForumActor(parsed.data.courseOfferingId);
    await enforceRateLimit(actor.id, "course-forum-chat", 15, 60);
    await prisma.courseChatMessage.create({
      data: {
        courseOfferingId: parsed.data.courseOfferingId,
        authorId: actor.id,
        body: parsed.data.body,
      },
    });
    revalidateForumViews(parsed.data.courseOfferingId);
    return { success: "Message sent." };
  });
}

export async function moderateCourseForumItem(
  _previousState: CourseForumActionState,
  formData: FormData,
): Promise<CourseForumActionState> {
  return handleAction(async () => {
    const parsed = moderationSchema.safeParse({
      courseOfferingId: formString(formData, "courseOfferingId"),
      kind: formString(formData, "kind"),
      contentId: formString(formData, "contentId"),
      action: formString(formData, "action"),
    });
    if (!parsed.success) {
      return { error: "This moderation request is invalid. Refresh and try again." };
    }

    const { actor, access } = await requireForumActor(parsed.data.courseOfferingId);
    if (parsed.data.action !== "hide" && !access.canModerate) {
      throw new CourseForumActionError("Only assigned course staff can lock discussions.");
    }

    if (parsed.data.action === "lock" || parsed.data.action === "unlock") {
      if (parsed.data.kind !== "topic") {
        throw new CourseForumActionError("Only discussions can be locked.");
      }
      const result = await prisma.forumTopic.updateMany({
        where: {
          id: parsed.data.contentId,
          courseOfferingId: parsed.data.courseOfferingId,
          deletedAt: null,
        },
        data: { isLocked: parsed.data.action === "lock" },
      });
      if (!result.count) throw new CourseForumActionError("This discussion is no longer available.");
    } else {
      const deletedAt = new Date();
      const whereAuthor = access.canModerate ? {} : { authorId: actor.id };
      let result: { count: number };
      if (parsed.data.kind === "topic") {
        result = await prisma.forumTopic.updateMany({
          where: {
            id: parsed.data.contentId,
            courseOfferingId: parsed.data.courseOfferingId,
            deletedAt: null,
            ...whereAuthor,
          },
          data: { deletedAt, deletedById: actor.id },
        });
      } else if (parsed.data.kind === "reply") {
        result = await prisma.forumReply.updateMany({
          where: {
            id: parsed.data.contentId,
            topic: {
              courseOfferingId: parsed.data.courseOfferingId,
              deletedAt: null,
            },
            deletedAt: null,
            ...whereAuthor,
          },
          data: { deletedAt, deletedById: actor.id },
        });
      } else {
        result = await prisma.courseChatMessage.updateMany({
          where: {
            id: parsed.data.contentId,
            courseOfferingId: parsed.data.courseOfferingId,
            deletedAt: null,
            ...whereAuthor,
          },
          data: { deletedAt, deletedById: actor.id },
        });
      }
      if (!result.count) {
        throw new CourseForumActionError("This content is no longer available or cannot be removed by your account.");
      }
    }

    revalidateForumViews(parsed.data.courseOfferingId);
    return { success: parsed.data.action === "hide" ? "Content removed." : "Discussion status updated." };
  });
}
