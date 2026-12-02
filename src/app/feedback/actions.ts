"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";
import {
  createWorkspaceNotifications,
  emailWorkspaceNotification,
} from "@/lib/notification-delivery";
import { checkRateLimit, rateLimitMessage } from "@/lib/rate-limit";

export type FeedbackActionState = {
  error?: string;
  success?: string;
};

class FeedbackActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FeedbackActionError";
  }
}

const uuidSchema = z.string().uuid();
const submitSchema = z.object({
  courseOfferingId: uuidSchema,
  recipientUserId: z.union([uuidSchema, z.literal("")]),
  message: z.string().trim().min(10, "Feedback must be at least 10 characters.").max(5000),
});
const responseSchema = z.object({
  feedbackId: uuidSchema,
  response: z.string().trim().min(2, "Enter a response.").max(5000),
});

function formString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

export async function submitCourseFeedback(
  _previousState: FeedbackActionState,
  formData: FormData,
): Promise<FeedbackActionState> {
  const parsed = submitSchema.safeParse({
    courseOfferingId: formString(formData, "courseOfferingId"),
    recipientUserId: formString(formData, "recipientUserId"),
    message: formString(formData, "message"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check your feedback and try again." };
  }

  const actor = await getCurrentUser();
  if (!actor || !actor.roles.includes("STUDENT") || !actor.permissions.includes("feedback.submit.own")) {
    return { error: "Only an enrolled student can submit course feedback." };
  }

  const rateLimit = await checkRateLimit("course-feedback-submit", actor.id, {
    limit: 5,
    windowSeconds: 60 * 60,
  });
  if (!rateLimit.allowed) return { error: rateLimitMessage(rateLimit.retryAfterSeconds) };

  try {
    const student = await prisma.student.findFirst({
      where: {
        userId: actor.id,
        user: { status: "ACTIVE", userRoles: { some: { role: { name: "STUDENT" } } } },
      },
      select: { id: true },
    });
    if (!student) {
      throw new FeedbackActionError("An active student profile is required.");
    }

    const offering = await prisma.courseOffering.findFirst({
      where: {
        id: parsed.data.courseOfferingId,
        course: { isActive: true },
        academicClass: { isActive: true },
      },
      select: {
        id: true,
        classId: true,
        academicYearId: true,
        course: { select: { code: true, title: true } },
        staff: {
          where: { user: { status: "ACTIVE" } },
          select: {
            user: { select: { id: true, email: true, firstName: true, lastName: true } },
          },
        },
      },
    });
    if (
      !offering ||
      !(await prisma.classEnrollment.findFirst({
        where: {
          studentId: student.id,
          classId: offering.classId,
          academicYearId: offering.academicYearId,
          isActive: true,
        },
        select: { id: true },
      }))
    ) {
      throw new FeedbackActionError("You must be actively enrolled in this course to submit feedback.");
    }

    const staff = offering.staff.map(({ user }) => user);
    if (!staff.length) {
      throw new FeedbackActionError("No active teaching staff is assigned to this course.");
    }
    if (
      parsed.data.recipientUserId &&
      !staff.some(({ id }) => id === parsed.data.recipientUserId)
    ) {
      throw new FeedbackActionError("Choose a lecturer assigned to this course.");
    }
    const recipients = parsed.data.recipientUserId
      ? staff.filter(({ id }) => id === parsed.data.recipientUserId)
      : staff;

    await prisma.$transaction(async (transaction) => {
      const created = await transaction.courseFeedback.create({
        data: {
          courseOfferingId: offering.id,
          studentId: student.id,
          recipientUserId: parsed.data.recipientUserId || null,
          message: parsed.data.message,
        },
        select: { id: true },
      });
      await createWorkspaceNotifications(transaction, recipients, {
        type: "FEEDBACK",
        title: "New course feedback",
        message: `A student submitted feedback for ${offering.course.code}. Open Feedback to review it.`,
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "COURSE_FEEDBACK_SUBMITTED",
          entityType: "CourseFeedback",
          entityId: created.id,
          metadata: {
            courseOfferingId: offering.id,
            recipientUserId: parsed.data.recipientUserId || null,
            messageLength: parsed.data.message.length,
          },
        },
      });
    });

    await emailWorkspaceNotification(
      recipients,
      {
        type: "FEEDBACK",
        title: "New course feedback",
        message: `A student submitted feedback for ${offering.course.code}. Open Feedback to review it.`,
      },
      "/feedback",
    );
    revalidatePath("/feedback");
    revalidatePath("/notifications");
    return { success: "Your feedback was sent to the course teaching team." };
  } catch (error) {
    if (error instanceof FeedbackActionError) return { error: error.message };
    console.error("Course feedback submission failed:", error);
    return { error: "We could not submit your feedback. Please try again." };
  }
}

export async function respondToCourseFeedback(
  _previousState: FeedbackActionState,
  formData: FormData,
): Promise<FeedbackActionState> {
  const parsed = responseSchema.safeParse({
    feedbackId: formString(formData, "feedbackId"),
    response: formString(formData, "response"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check your response and try again." };
  }

  const actor = await getCurrentUser();
  if (
    !actor ||
    (!actor.permissions.includes("feedback.manage") &&
      !actor.permissions.includes("feedback.manage.assigned"))
  ) {
    return { error: "You do not have permission to respond to course feedback." };
  }

  try {
    const feedback = await prisma.courseFeedback.findFirst({
      where: {
        id: parsed.data.feedbackId,
        status: "OPEN",
        courseOffering: {
          course: { isActive: true },
          academicClass: { isActive: true },
          ...(actor.permissions.includes("feedback.manage")
            ? {}
            : { staff: { some: { userId: actor.id } } }),
        },
        ...(actor.permissions.includes("feedback.manage")
          ? {}
          : { OR: [{ recipientUserId: null }, { recipientUserId: actor.id }] }),
      },
      select: {
        id: true,
        updatedAt: true,
        courseOfferingId: true,
        courseOffering: { select: { course: { select: { code: true } } } },
        student: {
          select: {
            user: { select: { id: true, email: true, firstName: true, lastName: true } },
          },
        },
      },
    });
    if (!feedback) {
      throw new FeedbackActionError("This open feedback is unavailable or outside your course permissions.");
    }

    const recipients = [feedback.student.user];
    await prisma.$transaction(async (transaction) => {
      const updated = await transaction.courseFeedback.updateMany({
        where: {
          id: feedback.id,
          status: "OPEN",
          updatedAt: feedback.updatedAt,
        },
        data: {
          response: parsed.data.response,
          status: "RESPONDED",
          respondedById: actor.id,
          respondedAt: new Date(),
        },
      });
      if (updated.count !== 1) {
        throw new FeedbackActionError("This feedback changed in another request. Refresh before replying.");
      }
      await createWorkspaceNotifications(transaction, recipients, {
        type: "FEEDBACK",
        title: "Your course feedback received a response",
        message: `Your feedback for ${feedback.courseOffering.course.code} has a response.`,
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "COURSE_FEEDBACK_RESPONDED",
          entityType: "CourseFeedback",
          entityId: feedback.id,
          metadata: {
            courseOfferingId: feedback.courseOfferingId,
            responseLength: parsed.data.response.length,
          },
        },
      });
    });

    await emailWorkspaceNotification(
      recipients,
      {
        type: "FEEDBACK",
        title: "Your course feedback received a response",
        message: `Your feedback for ${feedback.courseOffering.course.code} has a response. Sign in to view it.`,
      },
      "/feedback",
    );
    revalidatePath("/feedback");
    revalidatePath("/notifications");
    return { success: "Your response was sent to the student." };
  } catch (error) {
    if (error instanceof FeedbackActionError) return { error: error.message };
    console.error("Course feedback response failed:", error);
    return { error: "We could not send the response. Please try again." };
  }
}
