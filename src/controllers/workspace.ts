import type { RequestHandler } from "express";
import type { z } from "zod";
import * as workspaceServices from "../services/workspace";
import { userIdOf } from "../utils/locals";
import {
  listWorkspacesQuerySchema,
  listWorkspaceMembersQuerySchema,
} from "../validators/workspace";
import type {
  CreateWorkspaceInput,
  UpdateWorkspaceInput,
  UpdateWorkspaceMemberRoleInput,
} from "../validators/workspace";
export const createWorkspace: RequestHandler = async (req, res, next) => {
  try {
    const workspace = await workspaceServices.createWorkspace(
      userIdOf(res),
      res.locals.validated as CreateWorkspaceInput,
    );

    res.status(201).json({
      data: workspace,
    });
  } catch (err) {
    next(err);
  }
};

export const getAllWorkspaces: RequestHandler = async (req, res, next) => {
  try {
    const query = res.locals.validated as z.infer<
      typeof listWorkspacesQuerySchema
    >;

    const { items, total } = await workspaceServices.listWorkspaces(
      userIdOf(res),
      query,
    );

    res.status(200).json({
      data: items,
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
      },
    });
  } catch (err) {
    next(err);
  }
};

export const getWorkspaceById: RequestHandler = async (req, res, next) => {
  try {
    const workspace = await workspaceServices.getWorkspaceById(
      req.params.workspaceId as string,
    );

    res.status(200).json({
      data: workspace,
    });
  } catch (err) {
    next(err);
  }
};

export const updateWorkspace: RequestHandler = async (req, res, next) => {
  try {
    const workspace = await workspaceServices.updateWorkspace(
      req.params.workspaceId as string,
      res.locals.validated as UpdateWorkspaceInput,
    );

    res.status(200).json({
      data: workspace,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteWorkspace: RequestHandler = async (req, res, next) => {
  try {
    await workspaceServices.deleteWorkspace(req.params.workspaceId as string);

    res.status(204).send();
  } catch (err) {
    next(err);
  }
};

export const getWorkspaceMembers: RequestHandler = async (req, res, next) => {
  try {
    const query = res.locals.validated as z.infer<
      typeof listWorkspaceMembersQuerySchema
    >;

    const { items, total } = await workspaceServices.listWorkspaceMembers(
      req.params.workspaceId as string,
      query,
    );

    res.status(200).json({
      data: items,
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
      },
    });
  } catch (err) {
    next(err);
  }
};

export const updateWorkspaceMemberRole: RequestHandler = async (
  req,
  res,
  next,
) => {
  try {
    const result = await workspaceServices.updateWorkspaceMemberRole(
      req.params.workspaceId as string,
      req.params.memberId as string,
      userIdOf(res),
      res.locals.validated as UpdateWorkspaceMemberRoleInput,
    );

    res.status(200).json({ data: result });
  } catch (err) {
    next(err);
  }
};

export const removeWorkspaceMember: RequestHandler = async (req, res, next) => {
  try {
    await workspaceServices.removeWorkspaceMember(
      req.params.workspaceId as string,
      req.params.memberId as string,
      userIdOf(res),
    );

    res.status(200).json({
      data: { message: "Member removed successfully" },
    });
  } catch (err) {
    next(err);
  }
};

export const leaveWorkspace: RequestHandler = async (req, res, next) => {
  try {
    await workspaceServices.leaveWorkspace(
      req.params.workspaceId as string,
      userIdOf(res),
    );

    res.status(200).json({
      data: { message: "You left the workspace successfully" },
    });
  } catch (err) {
    next(err);
  }
};
