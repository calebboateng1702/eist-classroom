import { Prisma } from "../../generated/prisma/client";
import {
  sendWorkspaceNotificationEmails,
  type WorkspaceNotificationEmail,
} from "@/lib/transactional-email";

export type NotificationRecipient = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
};

export type WorkspaceNotification = {
  type: Prisma.NotificationCreateManyInput["type"];
  title: string;
  message: string;
  link?: string;
};

export async function createWorkspaceNotifications(
  transaction: Prisma.TransactionClient,
  recipients: NotificationRecipient[],
  notification: WorkspaceNotification,
) {
  const uniqueRecipients = [
    ...new Map(recipients.map((recipient) => [recipient.id, recipient])).values(),
  ];

  for (let offset = 0; offset < uniqueRecipients.length; offset += 500) {
    const batch = uniqueRecipients.slice(offset, offset + 500);
    if (!batch.length) continue;

    await transaction.notification.createMany({
      data: batch.map(({ id }) => ({
        userId: id,
        type: notification.type,
        title: notification.title,
        link: notification.link,
        message:
          notification.message.length > 500
            ? `${notification.message.slice(0, 497)}...`
            : notification.message,
      })),
    });
  }

  return uniqueRecipients;
}

export async function emailWorkspaceNotification(
  recipients: NotificationRecipient[],
  notification: WorkspaceNotification,
  destination:
    | "/assignments"
    | "/materials"
    | "/quizzes"
    | "/presentations"
    | "/feedback"
    | "/notifications",
) {
  const uniqueRecipients = [
    ...new Map(recipients.map((recipient) => [recipient.id, recipient])).values(),
  ];
  let failed = 0;

  for (let offset = 0; offset < uniqueRecipients.length; offset += 100) {
    const batch = uniqueRecipients.slice(offset, offset + 100);
    const messages: WorkspaceNotificationEmail[] = batch.map((recipient) => ({
          to: recipient.email,
          recipientName: `${recipient.firstName} ${recipient.lastName}`.trim(),
          title: notification.title,
          message: notification.message,
          destination,
        }));
    try {
      await sendWorkspaceNotificationEmails(messages);
    } catch (error) {
      failed += batch.length;
      console.error("Workspace notification email batch failed:", {
        type: notification.type,
        batchSize: batch.length,
        error: error instanceof Error ? error.message : "Unknown email error",
      });
    }
  }

  if (failed) {
    console.error("Workspace notification email delivery failed:", {
      type: notification.type,
      attempted: uniqueRecipients.length,
      failed,
    });
  }
}
