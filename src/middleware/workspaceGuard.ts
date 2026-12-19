import type { RequestHandler } from "express";
import { forbidden, notFound } from "../errors/httpError";
import { prisma } from "../services/database";
import type { WorkspaceRole } from "../utils/projectAccess";

type WorkspaceParams = {
  workspaceId: string;
};

const roleRank: Record<WorkspaceRole, number> = {
  OWNER: 4,
  ADMIN: 3,
  MEMBER: 2,
  VIEWER: 1,
};

export const requireWorkspaceRole = (
  minimumRole: WorkspaceRole,
): RequestHandler<WorkspaceParams> => {
  return async (req, res, next) => {
    try {
      const { workspaceId } = req.params;
      const userId = res.locals.userId;

      const membership = await prisma.workspaceMember.findFirst({
        where: {
          workspaceId,
          userId,
        },
        select: {
          role: true,
        },
      });

      if (!membership) {
        throw notFound("WORKSPACE_NOT_FOUND", "Workspace not found");
      }

      if (roleRank[membership.role] < roleRank[minimumRole]) {
        throw forbidden("You don't have permission to perform this action");
      }
      // We save the user's role so later middleware, controllers, or services can access it without querying the database again
      res.locals.workspaceRole = membership.role;

      next();
    } catch (error) {
      next(error);
    }
  };
};
