import { prisma } from "./database";

export async function listNotifications(
  userId: string,
  page: number = 1,
  pageSize: number = 20
) {
  const where = {
    recipientId: userId,
  };

  const [notifications, total, unreadCount] =
    await prisma.$transaction([
      prisma.notification.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: [
          { createdAt: "desc" },
          { id: "desc" },
        ],
        select: {
          id: true,
          type: true,
          projectId: true,
          taskId: true,
          commentId: true,
          readAt: true,
          createdAt: true,
          actor: {
            select: {
              id: true,
              name: true,
              avatarUrl: true,
            },
          },
          task: {
            select: {
              id: true,
              title: true,
              number: true,
            },
          },
        },
      }),

      prisma.notification.count({
        where,
      }),

      prisma.notification.count({
        where: {
          recipientId: userId,
          readAt: null,
        },
      }),
    ]);

  return {
    data: notifications,
    unreadCount,
    meta: {
      page,
      pageSize,
      total,
    },
  };
}

export async function markNotificationAsRead(
  notificationId: string,
  userId: string
) {
  return prisma.$transaction(async (tx) => {
    await tx.notification.updateMany({
      where: {
        id: notificationId,
        recipientId: userId,
        readAt: null,
      },
      data: {
        readAt: new Date(),
      },
    });

    return tx.notification.findFirst({
      where: {
        id: notificationId,
        recipientId: userId,
      },
      select: {
        id: true,
        readAt: true,
      },
    });
  });
}

export async function markAllNotificationsAsRead(
  userId: string
) {
  const result = await prisma.notification.updateMany({
    where: {
      recipientId: userId,
      readAt: null,
    },
    data: {
      readAt: new Date(),
    },
  });

  return {
    updatedCount: result.count,
  };
}