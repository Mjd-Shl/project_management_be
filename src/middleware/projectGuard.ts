import { RequestHandler } from "express";
import { prisma } from "../services/database";
import { Access } from "../utils/projectAccess";
import { conflict, forbidden, notFound } from "../errors/httpError";
import { userIdOf } from "../utils/responseLocals";

type ProjectParams = {
  projectId: string;
};

type TaskParams = {
  taskId: string;
};

type ItemParams = { 
  itemId: string 
};

type Permission =
  | "read"
  | "create"
  | "edit"
  | "delete"
  | "archive"
  | "unarchive";

const checkProjectAccess = async (
  projectId: string,
  userId: string,
  permission: Permission,
  res: Parameters<RequestHandler>[1],
) => {
  // 1. Check whether the project exists
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: {
      id: true,
      workspaceId: true,
      key: true,
      archivedAt: true,
    },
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
  // 3. Reject writes to archived projects.
  const allowedOnArchivedProject = ["read", "unarchive", "delete"].includes(
    permission,
  );

  if (project.archivedAt !== null && !allowedOnArchivedProject) {
    throw conflict("PROJECT_ARCHIVED", "Archived project cannot be modified");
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
};

export const requireProjectAccess = (
  permission: Permission,
): RequestHandler<ProjectParams> => {
  return async (req, res, next) => {
    try {
      const { projectId } = req.params;
      const userId = res.locals.userId;

      await checkProjectAccess(projectId, userId, permission, res);
      next();
    } catch (error) {
      next(error);
    }
  };
};

export const requireTaskProjectAccess = (
  permission: Permission,
): RequestHandler<TaskParams> => {
  return async (req, res, next) => {
    try {
      const { taskId } = req.params;
      const userId = res.locals.userId;

      // 1. Check whether the task exists and get its projectId
      const task = await prisma.task.findUnique({
        where: { id: taskId },
        select: { projectId: true },
      });

      if (!task) {
        throw notFound("TASK_NOT_FOUND", "Task not found");
      }

      // 2. Check the user's access to the task's project
      const projectId = task.projectId;
      await checkProjectAccess(projectId, userId, permission, res);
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

type LabelParams = {
  labelId: string;
};

export const requireLabelWorkspaceAccess: RequestHandler<LabelParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { labelId } = req.params;
    const userId = userIdOf(res);

    // 1. Check whether the label exists
    const label = await prisma.label.findUnique({
      where: { id: labelId },
      select: {
        id: true,
        workspaceId: true,
      },
    });

    if (!label) {
      throw notFound("LABEL_NOT_FOUND", "Label not found");
    }

    // 2. Check whether the user belongs to the label's workspace
    const membership = await prisma.workspaceMember.findFirst({
      where: {
        workspaceId: label.workspaceId,
        userId,
      },
      select: {
        role: true,
      },
    });

    if (!membership) {
      throw forbidden("You do not have access to this workspace");
    }

    // 3. Store the label and workspace role for later middleware/controllers
    res.locals.label = label;
    res.locals.workspaceRole = membership.role;

    next();
  } catch (error) {
    next(error);
  }
};

export const requireChecklistItemEdit: RequestHandler<ItemParams> = async (
  req,
  res,
  next,
) => {
  try {
    const userId = res.locals.userId;
    const { itemId } = req.params;

    const item = await prisma.checklistItem.findUnique({
      where: { id: itemId },
      select: {
        id: true,
        task: {
          select: {
            projectId: true,
          },
        },
      },
    });

    if (!item) {
      throw notFound("CHECKLIST_ITEM_NOT_FOUND", "Checklist item not found");
    }

    const project = await prisma.project.findUnique({
      where: { id: item.task.projectId },
      select: {
        id: true,
        workspaceId: true,
        archivedAt: true,
      },
    });

    if (!project) {
      throw notFound("PROJECT_NOT_FOUND", "Project not found");
    }

    if (project.archivedAt !== null) {
      throw conflict("PROJECT_ARCHIVED", "Archived project cannot be modified");
    }

    const workspaceMember = await prisma.workspaceMember.findFirst({
      where: {
        workspaceId: project.workspaceId,
        userId,
      },
      select: { role: true },
    });

    if (!workspaceMember) {
      throw forbidden("You don't have access to this workspace");
    }

    const isWorkspaceAdmin =
      workspaceMember.role === "OWNER" ||
      workspaceMember.role === "ADMIN";

    if (!isWorkspaceAdmin) {
      const projectMember = await prisma.projectMember.findFirst({
        where: {
          projectId: project.id,
          userId,
        },
        select: { role: true },
      });

      if (!projectMember) {
        throw forbidden("You are not a member of this project");
      }

      if (projectMember.role === "VIEWER") {
        throw forbidden("You have read-only access to this project");
      }
    }

    res.locals.checklistItem = item;
    next();
  } catch (error) {
    next(error);
  }
};