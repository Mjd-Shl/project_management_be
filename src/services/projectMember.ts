import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  prismaCode,
} from "../errors/httpError";
import { Prisma } from "../generated/prisma/client";
import type { ProjectSummary } from "../utils/locals";
import { Access, seesAllProjects } from "../utils/projectAccess";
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

async function lockProject(tx: Prisma.TransactionClient, projectId: string) {
  await tx.$queryRaw`
    SELECT "id" 
    FROM "project"
    WHERE "id" = ${projectId}
    FOR UPDATE
  `;

  const project = await tx.project.findUnique({
    where: { id: projectId },
    select: {
      id: true,
      workspaceId: true,
      name: true,
      key: true,
    },
  });
  if (!project) {
    throw notFound("PROJECT_NOT_FOUND", "Project not found");
  }

  return project;
}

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
  access: Access,
) => {
  // Only workspace OWNER/ADMIN or project ADMIN can add members.
  if (!seesAllProjects(access) && access.projectRole !== "ADMIN") {
    throw forbidden("You do not have permission to manage project members");
  }

  // Prevent granting a role higher than the actor's own role.
  if (
    !seesAllProjects(access) &&
    access.projectRole &&
    roleRank[data.role] > roleRank[access.projectRole]
  ) {
    throw forbidden("You cannot assign a role higher than your own role");
  }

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
      data: {
        projectId: project.id,
        userId: data.userId,
        role: data.role ?? "MEMBER",
      },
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
  access: Access,
): Promise<void> => {
  try {
    await prisma.$transaction(async (tx) => {
      // 1. Lock the project row.
      await lockProject(tx, projectId);

      // 2. Check whether the target is a member.
      const membership = await tx.projectMember.findUnique({
        where: {
          projectId_userId: {
            projectId,
            userId: targetUserId,
          },
        },
        select: {
          id: true,
          role: true,
        },
      });

      if (!membership) {
        throw notFound("MEMBER_NOT_FOUND", "Project member not found");
      }

      // 3. Only workspace admins and project admins can remove members.
      if (!seesAllProjects(access) && access.projectRole !== "ADMIN") {
        throw forbidden("You do not have permission to manage project members");
      }

      // 4. A user cannot remove someone with a higher role.
      if (
        access.projectRole &&
        roleRank[membership.role] > roleRank[access.projectRole]
      ) {
        throw forbidden(
          "You cannot remove a member with a higher role than your own",
        );
      }

      // 5. Prevent removing the last project ADMIN.
      if (membership.role === "ADMIN") {
        const adminCount = await tx.projectMember.count({
          where: {
            projectId,
            role: "ADMIN",
          },
        });

        if (adminCount <= 1) {
          throw conflict(
            "LAST_ADMIN",
            "The project must have at least one admin",
          );
        }
      }

      // 6. Remove task assignments.
      await tx.taskAssignee.deleteMany({
        where: {
          userId: targetUserId,
          task: { projectId },
        },
      });

      // 7. Remove project membership.
      return tx.projectMember.delete({
        where: { id: membership.id },
      });
    });
  } catch (error) {
    if (prismaCode(error) === "P2034") {
      throw conflict(
        "CONCURRENT_REMOVED",
        "Another member removed happened at the same time. Please retry.",
      );
    }

    throw error;
  }
};

export const updateMemberRole = async (
  projectId: string,
  targetUserId: string,
  newRole: ProjectMemberRole,
  access: Access,
) => {
  try {
    return await prisma.$transaction(async (tx) => {
      await lockProject(tx, projectId);
      // 1. Check whether the target is a member of this project.
      const member = await tx.projectMember.findUnique({
        where: {
          projectId_userId: {
            projectId,
            userId: targetUserId,
          },
        },
        select: {
          role: true,
        },
      });

      if (!member) {
        throw notFound("MEMBER_NOT_FOUND", "Project member not found");
      }

      // 2. Only project ADMINs and workspace admins can change roles.
      if (!seesAllProjects(access) && access.projectRole !== "ADMIN") {
        throw forbidden(
          "You do not have permission to manage project member roles",
        );
      }

      // 3. Prevent granting a role higher than the actor's own role.
      if (
        !seesAllProjects(access) &&
        access.projectRole &&
        roleRank[newRole] > roleRank[access.projectRole]
      ) {
        throw forbidden("You cannot assign a role higher than your own role");
      }

      // If an ADMIN is being demoted, check the remaining admins
      if (member.role === "ADMIN" && newRole !== "ADMIN") {
        const adminCount = await tx.projectMember.count({
          where: {
            projectId,
            role: "ADMIN",
          },
        });

        if (adminCount <= 1) {
          throw conflict(
            "LAST_ADMIN",
            "The project must have at least one admin",
          );
        }
      }
      // 4. Update the member's role.
      return tx.projectMember.update({
        where: {
          projectId_userId: {
            projectId,
            userId: targetUserId,
          },
        },
        data: {
          role: newRole,
        },
        select: memberSelect,
      });
    });
  } catch (error) {
    // Handle concurrent transaction conflicts.
    if (prismaCode(error) === "P2034") {
      throw conflict(
        "CONCURRENT_UPDATE",
        "Another member role update happened at the same time. Please retry.",
      );
    }

    throw error;
  }
};
