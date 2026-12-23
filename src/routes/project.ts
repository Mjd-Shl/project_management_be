import { Router } from "express";
import { validate } from "../middleware/validate";
import {
  createProjectSchema,
  listProjectsQuerySchema,
  projectParamsSchema,
  updateProjectSchema,
  workspaceParamsSchema,
} from "../validators/project";
import {
  archiveProject,
  createProject,
  deleteProject,
  getAllProjects,
  getProjectById,
  unarchiveProject,
  updateProject,
} from "../controllers/project";
import { authenticate } from "../middleware/authenticate";
import { requireProjectAccess } from "../middleware/projectGuard";
import { requireWorkspaceRole } from "../middleware/workspaceGuard";

const router = Router();

// Projects of a workspace
router.get(
  "/workspaces/:workspaceId/projects",
  authenticate,
  validate(workspaceParamsSchema, "params"),
  validate(listProjectsQuerySchema, "query"),
  requireWorkspaceRole("VIEWER"),
  getAllProjects,
);

router.post(
  "/workspaces/:workspaceId/projects",
  authenticate,
  validate(workspaceParamsSchema, "params"),
  requireWorkspaceRole("MEMBER"),
  validate(createProjectSchema, "body"),
  createProject,
);

// One project
router.get(
  "/projects/:projectId",
  authenticate,
  validate(projectParamsSchema, "params"),
  requireProjectAccess("read"),
  getProjectById,
);

router.patch(
  "/projects/:projectId",
  authenticate,
  validate(projectParamsSchema, "params"),
  requireProjectAccess("edit"),
  validate(updateProjectSchema, "body"),
  updateProject,
);

router.delete(
  "/projects/:projectId",
  authenticate,
  validate(projectParamsSchema, "params"),
  requireProjectAccess("delete"),
  deleteProject,
);

// archive: owners, admins, and project members(not viewers).
router.post(
  "/projects/:projectId/archive",
  authenticate,
  validate(projectParamsSchema, "params"),
  requireProjectAccess("archive"),
  archiveProject,
);

// restore: owners and admins only.
router.post(
  "/projects/:projectId/restore",
  authenticate,
  validate(projectParamsSchema, "params"),
  requireProjectAccess("unarchive"),
  unarchiveProject,
);

export default router;
