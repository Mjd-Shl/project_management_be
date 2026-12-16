import { Prisma } from "../generated/prisma/client";
import { prisma } from "./database";
import { sendMail } from "./mail";
import { logger } from "../lib/logger";

type NotificationInput = {
  recipientId: string;
  actorId?: string | null;
  type: Prisma.NotificationCreateManyInput["type"];
  projectId?: string | null;
  taskId?: string | null;
  commentId?: string | null;
  deduplicationKey?: string;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function createNotification(
  input: NotificationInput,
  tx: Prisma.TransactionClient
): Promise<string | null> {
  // Never notify users about their own actions.
  if (input.actorId === input.recipientId) {
    return null;
  }

  const data = {
    recipientId: input.recipientId,
    actorId: input.actorId ?? null,
    type: input.type,
    projectId: input.projectId ?? null,
    taskId: input.taskId ?? null,
    commentId: input.commentId ?? null,
    deduplicationKey: input.deduplicationKey ?? null,
  };

  const key = input.deduplicationKey;

  // Prevent duplicate scheduled reminders.
  if (key) {
    const result = await tx.notification.createMany({
      data: [data],
      skipDuplicates: true,
    });

    if (result.count === 0) {
      return null;
    }

    const notification =
      await tx.notification.findUniqueOrThrow({
        where: { deduplicationKey: key },
        select: { id: true },
      });

    return notification.id;
  }

  const notification = await tx.notification.create({
    data,
    select: { id: true },
  });

  return notification.id;
}

export async function sendNotificationEmails(
  ids: readonly (string | null)[]
): Promise<void> {
  for (const id of new Set(ids)) {
    if (!id) {
      continue;
    }

    try {
      const notification =
        await prisma.notification.findUnique({
          where: { id },
          include: {
            recipient: {
              select: {
                name: true,
                email: true,
                emailNotifications: true,
              },
            },
            actor: {
              select: { name: true },
            },
            task: {
              select: { title: true },
            },
          },
        });

      if (
        !notification ||
        notification.emailedAt ||
        !notification.recipient.emailNotifications
      ) {
        continue;
      }

      if (
        notification.type !== "TASK_ASSIGNED" &&
        notification.type !== "MENTIONED"
      ) {
        continue;
      }

      const actor = notification.actor?.name ?? "Someone";
      const task = notification.task?.title ?? "a task";

      const subject =
        notification.type === "TASK_ASSIGNED"
          ? "You have been assigned to a task"
          : "You have been mentioned";

      const message =
        notification.type === "TASK_ASSIGNED"
          ? `${actor} assigned you to ${task}.`
          : `${actor} mentioned you in ${task}.`;

      await sendMail({
        to: notification.recipient.email,
        subject,
        text: `Hello ${notification.recipient.name},\n\n${message}\n\nTaskline`,
        html: `
          <h2>${escapeHtml(subject)}</h2>
          <p>Hello ${escapeHtml(notification.recipient.name)},</p>
          <p>${escapeHtml(message)}</p>
          <p>Taskline</p>
        `,
      });

      await prisma.notification.updateMany({
        where: { id },
        data: {
          emailedAt: new Date(),
        },
      });
    } catch {
      logger.error(
        { notificationId: id },
        "Notification email delivery failed"
      );
    }
  }
}

export async function notify(
  input: NotificationInput,
  tx?: Prisma.TransactionClient
): Promise<string | null> {
  // When called inside another transaction,
  // only create the notification.
  if (tx) {
    return createNotification(input, tx);
  }

  const id = await prisma.$transaction(
    async (transaction) => {
      return createNotification(input, transaction);
    }
  );

  // Send emails only after the transaction commits.
  await sendNotificationEmails([id]);

  return id;
}