"use server";

import { Prisma } from "../../../generated/prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/current-user";
import { prisma } from "@/lib/prisma";

export type NotificationActionState = {
  error?: string;
};

class NotificationActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotificationActionError";
  }
}

const notificationIdSchema = z.string().uuid();

async function requireUser() {
  const user = await getCurrentUser();
  if (!user) {
    throw new NotificationActionError("Your session has expired. Sign in again.");
  }
  return user;
}

function actionError(error: unknown): NotificationActionState {
  if (error instanceof NotificationActionError) {
    return { error: error.message };
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    console.error("Notification action failed:", error);
    return { error: "We could not update that notification. Refresh and try again." };
  }
  console.error("Notification action failed:", error);
  return { error: "We could not update your notifications. Please try again." };
}

export async function markNotificationRead(
  _previousState: NotificationActionState,
  formData: FormData,
): Promise<NotificationActionState> {
  const parsedId = notificationIdSchema.safeParse(formData.get("notificationId"));
  if (!parsedId.success) {
    return { error: "This notification is unavailable. Refresh and try again." };
  }

  try {
    const user = await requireUser();
    const result = await prisma.notification.updateMany({
      where: {
        id: parsedId.data,
        userId: user.id,
        readAt: null,
      },
      data: { readAt: new Date() },
    });
    if (result.count === 0) {
      const notification = await prisma.notification.findFirst({
        where: { id: parsedId.data, userId: user.id },
        select: { id: true },
      });
      if (!notification) {
        throw new NotificationActionError("This notification is unavailable.");
      }
    }

    revalidatePath("/notifications");
    revalidatePath("/");
    return {};
  } catch (error) {
    return actionError(error);
  }
}

export async function markAllNotificationsRead(): Promise<NotificationActionState> {
  try {
    const user = await requireUser();
    await prisma.notification.updateMany({
      where: { userId: user.id, readAt: null },
      data: { readAt: new Date() },
    });
    revalidatePath("/notifications");
    revalidatePath("/");
    return {};
  } catch (error) {
    return actionError(error);
  }
}
