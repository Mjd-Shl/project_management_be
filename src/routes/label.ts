import { Router } from "express";
import { validate } from "../middleware/validate";
import { authenticate } from "../middleware/authenticate";
import {
  requireWorkspaceAccess,
  requireTaskProjectAccess,
  requireLabelWorkspaceAccess,
} from "../middleware/projectGuard";
import {
  workspaceLabelParamsSchema,
  labelParamsSchema,
  taskLabelParamsSchema,
  createLabelSchema,
  updateLabelSchema,
} from "../validators/label";
import {
  attachLabelToTask,
  createLabel,
  deleteLabel,
  getWorkspaceLabels,
  removeLabelFromTask,
  updateLabel,
} from "../controllers/label";
import { requireWorkspaceRole } from "../middleware/workspaceGuard";

const router = Router();

router.get(
  "/workspaces/:workspaceId/labels",
  authenticate,
  validate(workspaceLabelParamsSchema, "params"),
  requireWorkspaceAccess,
  getWorkspaceLabels,
);

router.post(
  "/workspaces/:workspaceId/labels",
  authenticate,
  validate(workspaceLabelParamsSchema, "params"),
  requireWorkspaceRole("MEMBER"),
  validate(createLabelSchema, "body"),
  createLabel,
);

router.patch(
  "/labels/:labelId",
  authenticate,
  validate(labelParamsSchema, "params"),
  requireLabelWorkspaceAccess,
  validate(updateLabelSchema, "body"),
  updateLabel,
);

router.delete(
  "/labels/:labelId",
  authenticate,
  validate(labelParamsSchema, "params"),
  requireLabelWorkspaceAccess,
  deleteLabel,
);

router.post(
  "/tasks/:taskId/labels/:labelId",
  authenticate,
  validate(taskLabelParamsSchema, "params"),
  requireTaskProjectAccess("edit"),
  attachLabelToTask,
);

router.delete(
  "/tasks/:taskId/labels/:labelId",
  authenticate,
  validate(taskLabelParamsSchema, "params"),
  requireTaskProjectAccess("edit"),
  removeLabelFromTask,
);

export default router;
