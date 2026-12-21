import type { RequestHandler } from "express";
import * as invitationService from "../services/invitation";
import { userIdOf } from "../utils/locals";

type WorkspaceParams = {
  workspaceId: string;
};

type InvitationParams = {
  invitationId: string;
  workspaceId?: string;
};

export const createInvitation: RequestHandler<WorkspaceParams> =
  async (req, res) => {
    const { email, role } = res.locals.validated;

    const invitation = await invitationService.createInvitation(
      req.params.workspaceId,
      userIdOf(res),
      email,
      role
    );

    res.status(201).json({
      data: invitation,
    });
  };

export const listInvitations: RequestHandler<WorkspaceParams> =
  async (req, res) => {
    const { page, pageSize } = res.locals.validated;

    const result = await invitationService.listInvitations(
      req.params.workspaceId,
      userIdOf(res),
      page,
      pageSize
    );

    res.status(200).json(result);
  };

export const acceptInvitation: RequestHandler =
  async (_req, res) => {
    const { token } = res.locals.validated;

    const member = await invitationService.acceptInvitation(
      token,
      userIdOf(res)
    );

    res.status(200).json({
      data: member,
    });
  };

export const resendInvitation: RequestHandler<InvitationParams> =
  async (req, res) => {
    const invitation = await invitationService.resendInvitation(
      req.params.invitationId,
      userIdOf(res),
      req.params.workspaceId
    );

    res.status(200).json({
      data: invitation,
    });
  };

export const cancelInvitation: RequestHandler<InvitationParams> =
  async (req, res) => {
    await invitationService.cancelInvitation(
      req.params.invitationId,
      userIdOf(res),
      req.params.workspaceId
    );

    res.status(200).json({
      data: {
        message: "Invitation cancelled successfully",
      },
    });
  };