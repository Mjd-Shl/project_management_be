import { RequestHandler } from "express";
import { prisma } from "../services/database";
import { Access } from "../utils/projectAccess";
import { conflict, forbidden, notFound } from "../errors/httpError";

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
         throw notFound("PROJECT_NOT_FOUND", "Project not found");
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
        throw forbidden("You don't have access to this workspace");
      }

      const workspaceRole = workspaceMember.role;

      // 3. Reject writes to archived projects for EVERY role.
      // Reading, restoring and deleting are still allowed.
      const allowedOnArchivedProject = [
        "read",
        "unarchive",
        "delete",
      ].includes(permission);

      if (project.archivedAt !== null && !allowedOnArchivedProject) {
        throw conflict(
          "PROJECT_ARCHIVED",
          "Archived project cannot be modified",
        );
      }

      // 4. Check project membership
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

      // 5. Workspace owners/admins have full project access
      if (isWorkspaceAdmin) {
        next();
        return;
      }

      // 6. Only workspace owners/admins can delete or restore
      if (permission === "delete" || permission === "unarchive") {
        throw forbidden("You don't have permission to perform this action");
      }

      // 7. Other users must be project members
      if (!projectMember) {
        throw forbidden("You are not a member of this project");
      }

      // 8. Viewer can read only, and cannot edit or archive
      if (
        projectMember.role === "VIEWER" &&
        (permission === "edit" || permission === "archive")
      ) {
        throw forbidden("You have read-only access to this project");
      }

      if(project.archivedAt && !["read", "unarchive", "delete"].includes(permission)
      ){
        throw conflict("PROJECT_ARCHIVED","Archived project cannot be modified");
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
      throw forbidden("You don't have access to this workspace");
    }
    res.locals.workspaceRole = membership.role;
    next();
  } catch (error) {
    next(error);
  }
};
