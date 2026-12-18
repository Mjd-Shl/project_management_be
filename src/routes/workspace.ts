import { Router } from "express";
import {
  createWorkspace,
  getAllWorkspaces,
  getWorkspaceById,
  getWorkspaceMembers,
  updateWorkspace,
  deleteWorkspace,
  updateWorkspaceMemberRole,
  removeWorkspaceMember,
  leaveWorkspace,
} from "../controllers/workspace";
import { authenticate } from "../middleware/authenticate";
import { validate } from "../middleware/validate";
import { requireWorkspaceRole } from "../middleware/workspaceGuard";
import {
  createWorkspaceSchema,
  listWorkspaceMembersQuerySchema,
  listWorkspacesQuerySchema,
  updateWorkspaceSchema,
  workspaceParamsSchema,
  workspaceMemberParamsSchema,
  updateWorkspaceMemberRoleSchema,
} from "../validators/workspace";

const router = Router();

// POST: Create a new workspace.
router.post(
  "/workspaces",
  authenticate,
  validate(createWorkspaceSchema, "body"),
  createWorkspace,
);

// GET: List all workspaces for the authenticated user.
router.get(
  "/workspaces",
  authenticate,
  validate(listWorkspacesQuerySchema, "query"),
  getAllWorkspaces,
);

// GET: Get a workspace by its ID.
router.get(
  "/workspaces/:workspaceId",
  authenticate,
  validate(workspaceParamsSchema, "params"),
  requireWorkspaceRole("VIEWER"),
  getWorkspaceById,
);

// PATCH: Update a workspace by its ID.
router.patch(
  "/workspaces/:workspaceId",
  authenticate,
  validate(workspaceParamsSchema, "params"),
  validate(updateWorkspaceSchema, "body"),
  requireWorkspaceRole("ADMIN"),
  updateWorkspace,
);

// DELETE: Delete a workspace by its ID.
router.delete(
  "/workspaces/:workspaceId",
  authenticate,
  validate(workspaceParamsSchema, "params"),
  requireWorkspaceRole("OWNER"),
  deleteWorkspace,
);

// GET: List all members of a workspace.
router.get(
  "/workspaces/:workspaceId/members",
  authenticate,
  validate(workspaceParamsSchema, "params"),
  validate(listWorkspaceMembersQuerySchema, "query"),
  requireWorkspaceRole("VIEWER"),
  getWorkspaceMembers,
);

//PATCH: update a workspace member role
router.patch(
  "/workspaces/:workspaceId/members/:memberId",
  authenticate,
  validate(workspaceMemberParamsSchema, "params"),
  validate(updateWorkspaceMemberRoleSchema, "body"),
  requireWorkspaceRole("ADMIN"),
  updateWorkspaceMemberRole,
);

//DELETE:Remove a member from the workspace.
router.delete(
  "/workspaces/:workspaceId/members/:memberId",
  authenticate,
  validate(workspaceMemberParamsSchema, "params"),
  requireWorkspaceRole("ADMIN"),
  removeWorkspaceMember,
);

//Delete:Allow the authenticated member to leave the workspace.
router.delete(
  "/workspaces/:workspaceId/leave",
  authenticate,
  validate(workspaceParamsSchema, "params"),
  requireWorkspaceRole("VIEWER"),
  leaveWorkspace,
);

export default router;
