import { Router } from "express";
import { authenticate } from "../middleware/authenticate";
import { validate } from "../middleware/validate";

import {
  listNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
} from "../controllers/notification";

import {
  listNotificationsSchema,
  notificationParamsSchema,
} from "../validators/notification";

const router = Router();

// List notifications and unread count
router.get(
  "/notifications",
  authenticate,
  validate(listNotificationsSchema, "query"),
  listNotifications
);

// Mark all notifications as read
router.patch(
  "/notifications/read-all",
  authenticate,
  markAllNotificationsAsRead
);

// Mark one notification as read
router.patch(
  "/notifications/:notificationId/read",
  authenticate,
  validate(notificationParamsSchema, "params"),
  markNotificationAsRead
);

export default router;