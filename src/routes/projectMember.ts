import { Router } from "express";
import {
  addMember,
  getMembers,
  removeMember,
  updateMemberRole,
} from "../controllers/projectMember";
import { authenticate } from "../middleware/authenticate";
import { requireProjectAccess } from "../middleware/projectGuard";
import { validate } from "../middleware/validate";
import {
  addMemberSchema,
  projectMemberParamsSchema,
  updateMemberRoleSchema,
} from "../validators/projectMember";
import { projectParamsSchema } from "../validators/project";

const router = Router();

router.get(
  "/projects/:projectId/members",
  authenticate,
  validate(projectParamsSchema, "params"),
  requireProjectAccess("read"),
  getMembers,
);

router.post(
  "/projects/:projectId/members",
  authenticate,
  validate(projectParamsSchema, "params"),
  requireProjectAccess("edit"),
  validate(addMemberSchema, "body"),
  addMember,
);

router.delete(
  "/projects/:projectId/members/:userId",
  authenticate,
  validate(projectMemberParamsSchema, "params"),
  requireProjectAccess("edit"),
  removeMember,
);

router.patch(
  "/projects/:projectId/members/:userId",
  authenticate,
  validate(projectMemberParamsSchema, "params"),
  validate(updateMemberRoleSchema, "body"),
  requireProjectAccess("edit"),
  updateMemberRole,
);

export default router;
