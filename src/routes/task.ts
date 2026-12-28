import { Router } from "express";
import { authenticate } from "../middleware/authenticate";
import { validate } from "../middleware/validate";
import {
  addTaskSchema,
  listTasksQuery,
  moveTaskSchema,
  projectTasksParamsSchema,
  taskAssigneeParamsSchema,
  taskIdParamsSchema,
  taskReferenceParamsSchema,
  updateTaskSchema,
} from "../validators/task";
import {
  requireProjectAccess,
  requireTaskProjectAccess,
} from "../middleware/projectGuard";
import {
  archiveTask,
  assignTask,
  createTask,
  deleteTask,
  getAllTasks,
  getTaskById,
  getTaskByReference,
  moveTask,
  restoreTask,
  unassignTask,
  updateTask,
} from "../controllers/task";

const router = Router();

router.get(
  "/projects/:projectId/tasks",
  authenticate,
  validate(projectTasksParamsSchema, "params"),
  validate(listTasksQuery, "query"),
  requireProjectAccess("read"),
  getAllTasks,
);

router.get(
  "/projects/:projectId/tasks/:ref",
  authenticate,
  validate(taskReferenceParamsSchema, "params"),
  requireProjectAccess("read"),
  getTaskByReference,
);

router.get(
  "/tasks/:taskId",
  authenticate,
  validate(taskIdParamsSchema, "params"),
  requireTaskProjectAccess("read"),
  getTaskById,
);

router.post(
  "/projects/:projectId/tasks",
  authenticate,
  validate(projectTasksParamsSchema, "params"),
  requireProjectAccess("edit"),
  validate(addTaskSchema, "body"),
  createTask,
);

router.patch(
  "/tasks/:taskId",
  authenticate,
  validate(taskIdParamsSchema, "params"),
  requireTaskProjectAccess("edit"),
  validate(updateTaskSchema, "body"),
  updateTask,
);

router.delete(
  "/tasks/:taskId",
  authenticate,
  validate(taskIdParamsSchema, "params"),
  requireTaskProjectAccess("edit"),
  deleteTask,
);

router.post(
  "/tasks/:taskId/archive",
  authenticate,
  validate(taskIdParamsSchema, "params"),
  requireTaskProjectAccess("edit"),
  archiveTask,
);

router.post(
  "/tasks/:taskId/restore",
  authenticate,
  validate(taskIdParamsSchema, "params"),
  requireTaskProjectAccess("edit"),
  restoreTask,
);

router.post(
  "/tasks/:taskId/assignees/:userId",
  authenticate,
  validate(taskAssigneeParamsSchema, "params"),
  requireTaskProjectAccess("edit"),
  assignTask,
);

router.delete(
  "/tasks/:taskId/assignees/:userId",
  authenticate,
  validate(taskAssigneeParamsSchema, "params"),
  requireTaskProjectAccess("edit"),
  unassignTask,
);

// Move task
router.post(
  "/tasks/:taskId/move",
  authenticate,
  validate(taskIdParamsSchema, "params"),
  requireTaskProjectAccess("edit"),
  validate(moveTaskSchema, "body"),
  moveTask,
);

export default router;
