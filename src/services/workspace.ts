import { conflict, forbidden, notFound, prismaCode } from "../errors/httpError";
import type {
  CreateWorkspaceInput,
  ListWorkspaceMembersQuery,
  ListWorkspacesQuery,
  UpdateWorkspaceInput,
  UpdateWorkspaceMemberRoleInput,
} from "../validators/workspace";
import { prisma } from "./database";

const workspaceSelect = {
  id: true,
  name: true,
  slug: true,
  ownerId: true,
  createdAt: true,
  updatedAt: true,
} as const;

const toSlug = (name: string): string => {
  return (
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "workspace"
  );
};

const generateUniqueSlug = async (name: string): Promise<string> => {
  const baseSlug = toSlug(name);
  let slug = baseSlug;
  let suffix = 2;

  while (
    await prisma.workspace.findUnique({
      where: { slug },
      select: { id: true },
    })
  ) {
    slug = `${baseSlug}-${suffix}`;
    suffix++;
  }

  return slug;
};

export const createWorkspace = async (
  userId: string,
  data: CreateWorkspaceInput,
) => {
  for (let attempt = 0; attempt < 5; attempt++) {
    const slug = await generateUniqueSlug(data.name);

    try {
      return await prisma.$transaction(async (tx) => {
        return tx.workspace.create({
          data: {
            name: data.name,
            slug,
            ownerId: userId,
            members: {
              create: {
                userId,
                role: "OWNER",
              },
            },
          },
          select: workspaceSelect,
        });
      });
    } catch (e) {
      if (prismaCode(e) !== "P2002") {
        throw e;
      }
    }
  }

  throw conflict(
    "SLUG_GENERATION_FAILED",
    "Could not generate a unique workspace slug. Please try again.",
  );
};

export const listWorkspaces = async (
  userId: string,
  query: ListWorkspacesQuery,
) => {
  const skip = (query.page - 1) * query.pageSize;

  const where = {
    members: {
      some: { userId },
    },
  };

  const [workspaces, total] = await Promise.all([
    prisma.workspace.findMany({
      where,
      select: {
        ...workspaceSelect,
        members: {
          where: { userId },
          select: { role: true },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip,
      take: query.pageSize,
    }),
    prisma.workspace.count({ where }),
  ]);

  const items = workspaces.map(({ members, ...workspace }) => ({
    ...workspace,
    myRole: members[0]?.role,
  }));
  return { items, total };
};
export const getWorkspaceById = async (workspaceId: string) => {
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: workspaceSelect,
  });

  if (!workspace) {
    throw notFound("WORKSPACE_NOT_FOUND", "Workspace not found");
  }

  return workspace;
};

export const updateWorkspace = async (
  workspaceId: string,
  data: UpdateWorkspaceInput,
) => {
  try {
    return await prisma.workspace.update({
      where: { id: workspaceId },
      data: data.name === undefined ? {} : { name: data.name },
      select: workspaceSelect,
    });
  } catch (error) {
    if (prismaCode(error) === "P2025") {
      throw notFound("WORKSPACE_NOT_FOUND", "Workspace not found");
    }

    throw error;
  }
};
export const deleteWorkspace = async (workspaceId: string): Promise<void> => {
  try {
    await prisma.workspace.delete({
      where: { id: workspaceId },
    });
  } catch (error) {
    if (prismaCode(error) === "P2025") {
      throw notFound("WORKSPACE_NOT_FOUND", "Workspace not found");
    }

    throw error;
  }
};

export const listWorkspaceMembers = async (
  workspaceId: string,
  query: ListWorkspaceMembersQuery,
) => {
  const skip = (query.page - 1) * query.pageSize;
  const where = { workspaceId };
  const [members, total] = await Promise.all([
    prisma.workspaceMember.findMany({
      where,
      select: {
        role: true,
        joinedAt: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            avatarUrl: true,
          },
        },
      },
      orderBy: [{ joinedAt: "asc" }, { userId: "asc" }],
      skip,
      take: query.pageSize,
    }),
    prisma.workspaceMember.count({ where }),
  ]);

  return { items: members, total };
};

export const updateWorkspaceMemberRole = async (
  workspaceId: string,
  memberId: string,
  actorUserId: string,
  data: UpdateWorkspaceMemberRoleInput,
) => {
  try {
    return await prisma.$transaction(
      async (tx) => {
        //Retrieve the actor's membership
        const actorMembership = await tx.workspaceMember.findUnique({
          where: {
            workspaceId_userId: {
              workspaceId,
              userId: actorUserId,
            },
          },
          select: {
            role: true,
          },
        });

        if (!actorMembership) {
          throw notFound("WORKSPACE_NOT_FOUND", "workspace not found");
        }
        //retrieve the target member
        const targetMembership = await tx.workspaceMember.findUnique({
          where: {
            workspaceId_userId: {
              workspaceId,
              userId: memberId,
            },
          },
          select: {
            role: true,
          },
        });

        if (!targetMembership) {
          throw notFound(
            "WORKSPACE_MEMBER_NOT_FOUND",
            "Workspace member not found",
          );
        }
        //get the roles
        const actorRole = actorMembership.role;
        const targetRole = targetMembership.role;
        const newRole = data.role;

        if (actorRole !== "OWNER" && actorRole !== "ADMIN") {
          throw forbidden(
            "only workspace owners and admins can change member roles",
          );
        }
        // only owner can promote someone to ADMIN or OWNER.
        if (
          actorRole !== "OWNER" &&
          (newRole === "ADMIN" || newRole === "OWNER")
        ) {
          throw forbidden("only workspace owners can assign this role");
        }

        //only owners can change an existing ADMIS's or OWNER's role.
        if (
          actorRole !== "OWNER" &&
          (targetRole === "ADMIN" || targetRole === "OWNER")
        ) {
          throw forbidden(
            "only workspace owners can change an existing ADMIN's or OWNER's role",
          );
        }
        //protect the last owner
        if (targetRole === "OWNER" && newRole !== "OWNER") {
          const ownerCount = await tx.workspaceMember.count({
            where: {
              workspaceId,
              role: "OWNER",
            },
          });
          if (ownerCount <= 1) {
            throw conflict(
              "LAST_WORKSPACE_OWNER",
              "a workspace must have at least one owner",
            );
          }

          const workspace = await tx.workspace.findUnique({
            where: { id: workspaceId },
            select: { ownerId: true },
          });

          if (workspace?.ownerId === memberId) {
            const replacementOwner = await tx.workspaceMember.findFirst({
              where: {
                workspaceId,
                role: "OWNER",
                userId: { not: memberId },
              },
              select: { userId: true },
            });

            if (!replacementOwner) {
              throw conflict(
                "LAST_WORKSPACE_OWNER",
                "a workspace must have at least one owner",
              );
            }

            await tx.workspace.update({
              where: { id: workspaceId },
              data: { ownerId: replacementOwner.userId },
            });
          }
        }
        //keep the workspace primary owner reference synchronized
        if (newRole === "OWNER") {
          await tx.workspace.update({
            where: { id: workspaceId },
            data: { ownerId: memberId },
          });
        }

        return tx.workspaceMember.update({
          where: {
            workspaceId_userId: {
              workspaceId,
              userId: memberId,
            },
          },
          data: { role: newRole },
          select: {
            userId: true,
            role: true,
            joinedAt: true,
          },
        });
      },
      {
        isolationLevel: "Serializable",
      },
    );
  } catch (error) {
    if (prismaCode(error) === "P2034") {
      throw conflict(
        "CONCURRENT_WORKSPACE_UPDATE",
        "the workspace changed during this operation. Please try again.",
      );
    }
    throw error;
  }
};

export const removeWorkspaceMember = async (
  workspaceId: string,
  memberId: string,
  actorUserId: string,
): Promise<void> => {
  try {
    await prisma.$transaction(
      async (tx) => {
        // 1. Find the user performing the action.
        const actorMembership = await tx.workspaceMember.findUnique({
          where: {
            workspaceId_userId: {
              workspaceId,
              userId: actorUserId,
            },
          },
          select: { role: true },
        });

        if (!actorMembership) {
          throw notFound("WORKSPACE_NOT_FOUND", "Workspace not found");
        }

        // 2. Find the member being removed.
        const targetMembership = await tx.workspaceMember.findUnique({
          where: {
            workspaceId_userId: {
              workspaceId,
              userId: memberId,
            },
          },
          select: { role: true },
        });

        if (!targetMembership) {
          throw notFound(
            "WORKSPACE_MEMBER_NOT_FOUND",
            "Workspace member not found",
          );
        }

        const actorRole = actorMembership.role;
        const targetRole = targetMembership.role;
        const isSelfRemoval = actorUserId === memberId;

        // 3. Only owners and admins can remove members.
        if (!isSelfRemoval && actorRole !== "OWNER" && actorRole !== "ADMIN") {
          throw forbidden(
            "Only workspace owners and admins can remove members",
          );
        }

        // 4. Only owners can remove admins or other owners.
        if (
          !isSelfRemoval &&
          actorRole !== "OWNER" &&
          (targetRole === "OWNER" || targetRole === "ADMIN")
        ) {
          throw forbidden("Only workspace owners can remove admins or owners");
        }

        // 5. Protect the last workspace owner.
        if (targetRole === "OWNER") {
          const ownerCount = await tx.workspaceMember.count({
            where: {
              workspaceId,
              role: "OWNER",
            },
          });

          if (ownerCount <= 1) {
            throw conflict(
              "LAST_WORKSPACE_OWNER",
              "A workspace must have at least one owner",
            );
          }

          // If this is the primary owner, assign another owner.
          const workspace = await tx.workspace.findUnique({
            where: { id: workspaceId },
            select: { ownerId: true },
          });

          if (workspace?.ownerId === memberId) {
            const replacementOwner = await tx.workspaceMember.findFirst({
              where: {
                workspaceId,
                role: "OWNER",
                userId: { not: memberId },
              },
              select: { userId: true },
            });

            if (!replacementOwner) {
              throw conflict(
                "LAST_WORKSPACE_OWNER",
                "A workspace must have at least one owner",
              );
            }

            await tx.workspace.update({
              where: { id: workspaceId },
              data: { ownerId: replacementOwner.userId },
            });
          }
        }

        // 6. Remove the member from all projects in this workspace.
        await tx.projectMember.deleteMany({
          where: {
            userId: memberId,
            project: {
              workspaceId,
            },
          },
        });

        // 7. Unassign the member from open tasks only.
        await tx.taskAssignee.deleteMany({
          where: {
            userId: memberId,
            task: {
              completedAt: null,
              project: {
                workspaceId,
              },
            },
          },
        });

        // 8. Finally, remove their workspace membership.
        await tx.workspaceMember.delete({
          where: {
            workspaceId_userId: {
              workspaceId,
              userId: memberId,
            },
          },
        });
      },
      {
        isolationLevel: "Serializable",
      },
    );
  } catch (error) {
    if (prismaCode(error) === "P2034") {
      throw conflict(
        "CONCURRENT_WORKSPACE_UPDATE",
        "The workspace changed during this operation. Please try again.",
      );
    }

    throw error;
  }
};

export const leaveWorkspace = async (
  workspaceId: string,
  userId: string,
): Promise<void> => {
  return removeWorkspaceMember(workspaceId, userId, userId);
};
