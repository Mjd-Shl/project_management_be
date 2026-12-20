import { Router } from "express";
import { authenticate } from "../middleware/authenticate";
import {
  requireTaskProjectAccess,
  requireChecklistItemEdit,
} from "../middleware/projectGuard";
import { validate } from "../middleware/validate";
import {
  taskChecklistParamsSchema,
  checklistItemParamsSchema,
  createChecklistItemSchema,
  updateChecklistItemSchema,
  reorderChecklistSchema,
} from "../validators/checklist";
import {
  createChecklistItem,
  deleteChecklistItem,
  getChecklistItems,
  reorderChecklistItems,
  updateChecklistItem,
} from "../controllers/checklist";

const router = Router();

router.get(
  "/tasks/:taskId/checklist",
  authenticate,
  validate(taskChecklistParamsSchema, "params"),
  requireTaskProjectAccess("read"),
  getChecklistItems,
);

router.post(
  "/tasks/:taskId/checklist",
  authenticate,
  validate(taskChecklistParamsSchema, "params"),
  requireTaskProjectAccess("edit"),
  validate(createChecklistItemSchema, "body"),
  createChecklistItem,
);

router.patch(
  "/tasks/:taskId/checklist/order",
  authenticate,
  validate(taskChecklistParamsSchema, "params"),
  requireTaskProjectAccess("edit"),
  validate(reorderChecklistSchema, "body"),
  reorderChecklistItems,
);

router.patch(
  "/tasks/:taskId/checklist/:itemId",
  authenticate,
  validate(checklistItemParamsSchema, "params"),
  requireChecklistItemEdit,
  validate(updateChecklistItemSchema, "body"),
  updateChecklistItem,
);

router.delete(
  "/tasks/:taskId/checklist/:itemId",
  authenticate,
  validate(checklistItemParamsSchema, "params"),
  requireChecklistItemEdit,
  deleteChecklistItem,
);



export default router;
