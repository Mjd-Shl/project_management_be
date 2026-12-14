import { RequestHandler } from "express";
import { prisma } from "../services/database";
import { Access } from "../utils/projectAccess";

type ProjectParams = {
  projectId: string;
};

type Permission =
  | "read"
  | "create"
  | "edit"
  | "delete"
  | "archive"
  | "unarchive";

export const requireProjectAccess = (
  permission: Permission,
): RequestHandler<ProjectParams> => {
  return async (req, res, next) => {
    try {
      const { projectId } = req.params;
      const userId = res.locals.userId;

      // 1. Check whether the project exists
      const project = await prisma.project.findUnique({
        where: { id: projectId },
        select: { id: true, workspaceId: true, archivedAt: true },
      });

      if (!project) {
        res.status(404).json({
          status: false,
          message: "Project not found",
        });
        return;
      }

      // Make the project available to controllers and services.
      res.locals.project = project;

      // 2. Check the user's workspace membership
      const workspaceMember = await prisma.workspaceMember.findFirst({
        where: {
          workspaceId: project.workspaceId,
          userId,
        },
      });

      if (!workspaceMember) {
        res.status(403).json({
          status: false,
          message: "You don't have access to this workspace",
        });
        return;
      }

      const workspaceRole = workspaceMember.role;

      // 3. Check project membership
      const projectMember = await prisma.projectMember.findFirst({
        where: {
          projectId,
          userId,
        },
        select: { role: true },
      });

      const access: Access = {
        workspaceRole,
        projectRole: projectMember?.role ?? null,
      };

      res.locals.projectAccess = access;

      const isWorkspaceAdmin =
        workspaceRole === "OWNER" || workspaceRole === "ADMIN";

      if (isWorkspaceAdmin) {
        next();
        return;
      }

      // 4. Only workspace owners/admins can delete or restore
      if (permission === "delete" || permission === "unarchive") {
        res.status(403).json({
          status: false,
          message: "You don't have permission to perform this action",
        });
        return;
      }

      if (!projectMember) {
        res.status(403).json({
          status: false,
          message: "You are not a member of this project",
        });
        return;
      }

      // Viewer can read only, and cannot edit or archive
      if (
        projectMember.role === "VIEWER" &&
        (permission === "edit" || permission === "archive")
      ) {
        res.status(403).json({
          status: false,
          message: "You have read-only access to this project",
        });
        return;
      }

      if(project.archivedAt && !["read", "unarchive", "delete"].includes(permission)
      ){
        res.status(409).json({
          status: false,
          message: "Archived project cannot be modified",
        });
        return;
      }
      next();
    } catch (error) {
      next(error);
    }
  };
};

export const requireWorkspaceAccess: RequestHandler<{
  workspaceId: string;
}> = async (req, res, next) => {
  try {
    const { workspaceId } = req.params;
    const userId = res.locals.userId;

    const membership = await prisma.workspaceMember.findFirst({
      where: {
        workspaceId,
        userId,
      },
    });

    if (!membership) {
      res.status(403).json({
        status: false,
        message: "You don't have access to this workspace",
      });
      return;
    }
    res.locals.workspaceRole = membership.role;
    next();
  } catch (error) {
    next(error);
  }
};
