import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  prismaCode,
} from "../errors/httpError";
import type { ProjectSummary } from "../utils/responseLocals";
import { Access } from "../utils/projectAccess";
import type { AddMemberInput } from "../validators/projectMember";
import { prisma } from "./database";

const memberSelect = {
  role: true,
  joinedAt: true,
  user: { select: { id: true, name: true, avatarUrl: true } },
} as const;

type ProjectMemberRole = "ADMIN" | "MEMBER" | "VIEWER";

const roleRank: Record<ProjectMemberRole, number> = {
  VIEWER: 1,
  MEMBER: 2,
  ADMIN: 3,
};

export const listMembers = async (projectId: string) => {
  return prisma.projectMember.findMany({
    where: { projectId },
    select: memberSelect,
    orderBy: { joinedAt: "asc" },
  });
};

export const addMember = async (
  project: ProjectSummary,
  data: AddMemberInput,
) => {
  // Only people who are already in the workspace can join one of its projects.
  const inWorkspace = await prisma.workspaceMember.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId: project.workspaceId,
        userId: data.userId,
      },
    },
    select: { userId: true },
  });
  if (!inWorkspace) {
    throw badRequest(
      "USER_NOT_IN_WORKSPACE",
      "That user is not a member of this workspace",
    );
  }

  try {
    return await prisma.projectMember.create({
      data: { projectId: project.id, userId: data.userId, role: data.role },
      select: memberSelect,
    });
  } catch (e) {
    if (prismaCode(e) === "P2002")
      throw conflict("ALREADY_MEMBER", "That user is already in this project");
    throw e;
  }
};

export const removeMember = async (
  projectId: string,
  targetUserId: string,
): Promise<void> => {
  const membership = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId: targetUserId } },
    select: { id: true },
  });
  if (!membership)
    throw notFound("MEMBER_NOT_FOUND", "That user is not in this project");

  await prisma.$transaction([
    // someone who leaves the project should not stay assigned to its tasks
    prisma.taskAssignee.deleteMany({
      where: { userId: targetUserId, task: { projectId } },
    }),
    prisma.projectMember.delete({ where: { id: membership.id } }),
  ]);
};

export const updateMemberRole = async (
  projectId: string,
  targetUserId: string,
  newRole: ProjectMemberRole,
  actorUserId: string,
  access: Access,
) => {
  // 1. Check whether the target is a member of this project.
  const target = await prisma.projectMember.findUnique({
    where: {
      projectId_userId: {
        projectId,
        userId: targetUserId,
      },
    },
  });

  if (!target) {
    throw notFound("NOT_FOUND", "Project member not found");
  }

  // 2. Determine whether the actor is a workspace admin.
  const isWorkspaceAdmin =
    access.workspaceRole === "OWNER" || access.workspaceRole === "ADMIN";

  // 3. Only project ADMINs and workspace admins can change roles.
  if (!isWorkspaceAdmin && access.projectRole !== "ADMIN") {
    throw forbidden(
      "You do not have permission to manage project member roles",
    );
  }

  // 4. Prevent granting a role higher than the actor's own role.
  if (
    !isWorkspaceAdmin &&
    access.projectRole &&
    roleRank[newRole] > roleRank[access.projectRole]
  ) {
    throw forbidden("You cannot assign a role higher than your own role");
  }

  // 5. Do not allow the last project ADMIN to be demoted.
  if (target.role === "ADMIN" && newRole !== "ADMIN") {
    const adminCount = await prisma.projectMember.count({
      where: {
        projectId,
        role: "ADMIN",
      },
    });

    if (adminCount <= 1) {
      throw conflict(
        "LAST_PROJECT_ADMIN",
        "The last project admin cannot be demoted",
      );
    }
  }

  // 6. Update only the role. Do not delete or recreate membership.
  const updatedMember = await prisma.projectMember.update({
    where: {
      projectId_userId: {
        projectId,
        userId: targetUserId,
      },
    },
    data: {
      role: newRole,
    },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  });

  return updatedMember;
};
