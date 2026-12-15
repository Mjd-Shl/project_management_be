import { Router } from "express";
import { authenticate } from "../middleware/authenticate";
import { validate } from "../middleware/validate";

import {
  createInvitation,
  listInvitations,
  acceptInvitation,
  resendInvitation,
  cancelInvitation,
} from "../controllers/invitation";

import {
  createInvitationSchema,
  acceptInvitationSchema,
  workspaceInvitationParamsSchema,
  invitationParamsSchema,
  nestedInvitationParamsSchema,
  invitationPaginationSchema,
} from "../validators/invitation";

const router = Router();

// Create invitation
router.post(
  "/workspaces/:workspaceId/invitations",
  authenticate,
  validate(workspaceInvitationParamsSchema, "params"),
  validate(createInvitationSchema, "body"),
  createInvitation
);

// List pending invitations
router.get(
  "/workspaces/:workspaceId/invitations",
  authenticate,
  validate(workspaceInvitationParamsSchema, "params"),
  validate(invitationPaginationSchema, "query"),
  listInvitations
);

// Accept invitation
router.post(
  "/invitations/accept",
  authenticate,
  validate(acceptInvitationSchema, "body"),
  acceptInvitation
);

// Resend invitation
router.post(
  "/invitations/:invitationId/resend",
  authenticate,
  validate(invitationParamsSchema, "params"),
  resendInvitation
);

// Cancel invitation
router.delete(
  "/invitations/:invitationId",
  authenticate,
  validate(invitationParamsSchema, "params"),
  cancelInvitation
);

// OpenAPI-compatible resend route
router.post(
  "/workspaces/:workspaceId/invitations/:invitationId/resend",
  authenticate,
  validate(nestedInvitationParamsSchema, "params"),
  resendInvitation
);

// OpenAPI-compatible cancel route
router.delete(
  "/workspaces/:workspaceId/invitations/:invitationId",
  authenticate,
  validate(nestedInvitationParamsSchema, "params"),
  cancelInvitation
);

export default router;