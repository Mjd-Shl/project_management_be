import {
  badRequest,
  conflict,
  notFound,
  prismaCode,
} from "../errors/httpError";
import type { ProjectSummary } from "../utils/locals";
import type { AddMemberInput } from "../validators/member";
import { prisma } from "./database";

const memberSelect = {
  role: true,
  joinedAt: true,
  user: { select: { id: true, name: true, avatarUrl: true } },
} as const;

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
