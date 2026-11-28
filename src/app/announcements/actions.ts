"use server";

import { Prisma } from "../../../generated/prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";

export type AnnouncementActionState = {
  error?: string;
  success?: string;
};

class AnnouncementActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AnnouncementActionError";
  }
}

const uuidSchema = z.string().uuid();
const announcementSchema = z.object({
  targetType: z.enum(["offering", "institution"]),
  courseOfferingId: z.string(),
  title: z.string().trim().min(2).max(160),
  content: z.string().trim().min(5).max(10000),
});

function readString(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function validationMessage(error: z.ZodError) {
  return [...new Set(error.issues.map((issue) => issue.message))].join(" ");
}

function actionError(error: unknown): AnnouncementActionState {
  if (error instanceof AnnouncementActionError) {
    return { error: error.message };
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2003" || error.code === "P2025") {
      return { error: "The selected course offering is unavailable. Refresh and retry." };
    }
  }
  console.error("Announcement action failed:", error);
  return { error: "We could not save the announcement. Please try again." };
}

async function getManager() {
  const user = await getCurrentUser();
  if (!user) {
    throw new AnnouncementActionError("Your session has expired. Sign in again.");
  }
  if (
    !user.permissions.includes("announcements.manage") &&
    !user.permissions.includes("announcements.manage.assigned")
  ) {
    throw new AnnouncementActionError("You do not have permission to manage announcements.");
  }
  return user;
}

export async function createAnnouncement(
  _previousState: AnnouncementActionState,
  formData: FormData,
): Promise<AnnouncementActionState> {
  const parsed = announcementSchema.safeParse({
    targetType: readString(formData, "targetType"),
    courseOfferingId: readString(formData, "courseOfferingId"),
    title: readString(formData, "title"),
    content: readString(formData, "content"),
  });
  if (!parsed.success) {
    return { error: validationMessage(parsed.error) };
  }

  try {
    const actor = await getManager();
    const isGlobalManager = actor.permissions.includes("announcements.manage");
    const offeringId =
      parsed.data.targetType === "offering" ? parsed.data.courseOfferingId : null;

    if (parsed.data.targetType === "institution" && !isGlobalManager) {
      throw new AnnouncementActionError(
        "Only institution-wide announcement managers can create global announcements.",
      );
    }
    if (parsed.data.targetType === "offering" && !uuidSchema.safeParse(offeringId).success) {
      throw new AnnouncementActionError("Select an eligible course offering.");
    }

    await prisma.$transaction(async (transaction) => {
      if (offeringId) {
        const offering = await transaction.courseOffering.findFirst({
          where: {
            id: offeringId,
            course: { isActive: true },
            academicClass: { isActive: true },
            ...(isGlobalManager ? {} : { staff: { some: { userId: actor.id } } }),
          },
          select: { id: true },
        });
        if (!offering) {
          throw new AnnouncementActionError(
            "Choose an active course offering assigned to you.",
          );
        }
      }

      const announcement = await transaction.announcement.create({
        data: {
          createdById: actor.id,
          courseOfferingId: offeringId,
          title: parsed.data.title,
          content: parsed.data.content,
          status: "DRAFT",
        },
        select: { id: true },
      });

      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "ANNOUNCEMENT_DRAFT_CREATED",
          entityType: "Announcement",
          entityId: announcement.id,
          metadata: {
            courseOfferingId: offeringId,
            institutionWide: offeringId === null,
            title: parsed.data.title,
          },
        },
      });
    });

    revalidatePath("/announcements");
    return { success: "Announcement draft saved. Review it below and publish when ready." };
  } catch (error) {
    return actionError(error);
  }
}

export async function publishAnnouncement(
  _previousState: AnnouncementActionState,
  formData: FormData,
): Promise<AnnouncementActionState> {
  const announcementId = uuidSchema.safeParse(readString(formData, "announcementId"));
  if (!announcementId.success) {
    return { error: "This announcement is unavailable. Refresh and try again." };
  }

  try {
    const actor = await getManager();
    const canManageAll = actor.permissions.includes("announcements.manage");
    await prisma.$transaction(async (transaction) => {
      const announcement = await transaction.announcement.findFirst({
        where: {
          id: announcementId.data,
          status: "DRAFT",
          ...(canManageAll
            ? {}
            : {
                courseOffering: {
                  staff: { some: { userId: actor.id } },
                  course: { isActive: true },
                  academicClass: { isActive: true },
                },
              }),
        },
        select: {
          id: true,
          title: true,
          content: true,
          courseOfferingId: true,
          courseOffering: {
            select: { classId: true, academicYearId: true },
          },
        },
      });
      if (!announcement) {
        throw new AnnouncementActionError(
          "This draft is unavailable or outside your announcement permissions.",
        );
      }

      const students = announcement.courseOffering
        ? await transaction.classEnrollment.findMany({
            where: {
              classId: announcement.courseOffering.classId,
              academicYearId: announcement.courseOffering.academicYearId,
              isActive: true,
              student: {
                user: {
                  status: "ACTIVE",
                  userRoles: { some: { role: { name: "STUDENT" } } },
                },
              },
            },
            select: { student: { select: { userId: true } } },
          }).then((enrollments) => enrollments.map(({ student }) => student.userId))
        : await transaction.user.findMany({
            where: {
              status: "ACTIVE",
              userRoles: { some: { role: { name: "STUDENT" } } },
              studentProfile: { isNot: null },
            },
            select: { id: true },
          }).then((users) => users.map(({ id }) => id));

      const publishResult = await transaction.announcement.updateMany({
        where: { id: announcement.id, status: "DRAFT" },
        data: { status: "PUBLISHED", publishedAt: new Date() },
      });
      if (publishResult.count !== 1) {
        throw new AnnouncementActionError(
          "This draft was already published. Refresh to see the latest status.",
        );
      }

      for (let offset = 0; offset < students.length; offset += 500) {
        const recipients = students.slice(offset, offset + 500);
        await transaction.notification.createMany({
          data: recipients.map((userId) => ({
            userId,
            announcementId: announcement.id,
            type: "ANNOUNCEMENT",
            title: announcement.title,
            message:
              announcement.content.length > 500
                ? `${announcement.content.slice(0, 497)}...`
                : announcement.content,
          })),
        });
      }

      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "ANNOUNCEMENT_PUBLISHED",
          entityType: "Announcement",
          entityId: announcement.id,
          metadata: {
            courseOfferingId: announcement.courseOfferingId,
            recipientCount: students.length,
          },
        },
      });
    });

    revalidatePath("/announcements");
    revalidatePath("/");
    return { success: "Announcement published and notifications created." };
  } catch (error) {
    return actionError(error);
  }
}
