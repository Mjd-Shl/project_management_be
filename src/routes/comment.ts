import { Router } from "express";
import {
  createTaskComment,
  deleteComment,
  getTaskComments,
  updateComment,
} from "../controllers/comment";
import { authenticate } from "../middleware/authenticate";
import { requireProjectAccess } from "../middleware/projectGuard";
import {
  resolveCommentProject,
  resolveTaskProject,
} from "../middleware/commentProject";
import { validate } from "../middleware/validate";
import {
  commentBodySchema,
  commentParamsSchema,
  commentQuerySchema,
  taskCommentParamsSchema,
} from "../validators/comment";

const router = Router();

// GET: List comments for a task.
router.get(
  "/tasks/:taskId/comments",
  authenticate,
  validate(taskCommentParamsSchema, "params"),
  validate(commentQuerySchema, "query"),
  resolveTaskProject,
  requireProjectAccess("read"),
  getTaskComments,
);

// POST: Create a comment on a task.
router.post(
  "/tasks/:taskId/comments",
  authenticate,
  validate(taskCommentParamsSchema, "params"),
  validate(commentBodySchema, "body"),
  resolveTaskProject,
  requireProjectAccess("create"),
  createTaskComment,
);

// PATCH: Edit an existing comment.
router.patch(
  "/comments/:commentId",
  authenticate,
  validate(commentParamsSchema, "params"),
  validate(commentBodySchema, "body"),
  resolveCommentProject,
  requireProjectAccess("create"),
  updateComment,
);

// DELETE: Delete an existing comment.
router.delete(
  "/comments/:commentId",
  authenticate,
  validate(commentParamsSchema, "params"),
  resolveCommentProject,
  requireProjectAccess("create"),
  deleteComment,
);

export default router;
