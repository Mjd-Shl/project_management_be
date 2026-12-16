import type { RequestHandler } from "express";
import * as notificationService from "../services/notificationInbox";
import { userIdOf } from "../utils/locals";

type NotificationParams = {
  notificationId: string;
};

export const listNotifications: RequestHandler =
  async (_req, res) => {
    const { page, pageSize } = res.locals.validated;

    const result =
      await notificationService.listNotifications(
        userIdOf(res),
        page,
        pageSize
      );

    res.status(200).json(result);
  };

export const markNotificationAsRead: RequestHandler<NotificationParams> =
  async (req, res) => {
    const notification =
      await notificationService.markNotificationAsRead(
        req.params.notificationId,
        userIdOf(res)
      );

    if (!notification) {
      res.status(404).json({
        error: {
          code: "NOTIFICATION_NOT_FOUND",
          message: "Notification not found",
        },
      });
      return;
    }

    res.status(200).json({
      data: notification,
    });
  };

export const markAllNotificationsAsRead: RequestHandler =
  async (_req, res) => {
    const result =
      await notificationService.markAllNotificationsAsRead(
        userIdOf(res)
      );

    res.status(200).json({
      data: result,
    });
  };