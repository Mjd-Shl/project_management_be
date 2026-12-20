import { randomBytes, createHash } from "node:crypto";
import { Prisma } from "../generated/prisma/client";
import { prisma } from "./database";
import { env } from "../config/env";
import { sendMail } from "./mail";
import { invitationTemplate } from "./mailTemplates";
import {
  HttpError,
  conflict,
  forbidden,
  notFound,
} from "../errors/httpError";

type InvitationRole = "ADMIN" | "MEMBER";

const INVITATION_EXPIRY = 7 * 24 * 60 * 60 * 1000;

const invitationSelect = {
  id: true,
  workspaceId: true,
  email: true,
  role: true,
  status: true,
  expiresAt: true,
  createdAt: true,
  invitedBy: {
    select: {
      id: true,
      name: true,
      email: true,
    },
  },
} as const;

function hashToken(token: string): string {
  return createHash("sha256")
    .update(token)
    .digest("hex");
}

function generateToken(): string {
  return randomBytes(32).toString("hex");
}

function getExpiry(): Date {
  return new Date(Date.now() + INVITATION_EXPIRY);
}

function createInvitationUrl(token: string): string {
  const frontendUrl =
    env.FRONTEND_URL ??
    (env.NODE_ENV === "production"
      ? undefined
      : "http://localhost:5173");

  if (!frontendUrl) {
    throw new Error("FRONTEND_URL is not configured");
  }

  const url = new URL("/invitations/accept", frontendUrl);

  if (
    !["http:", "https:"].includes(url.protocol) ||
    (env.NODE_ENV === "production" && url.protocol !== "https:")
  ) {
    throw new Error("Invalid frontend URL");
  }

  url.searchParams.set("token", token);

  return url.toString();
}

async function lockWorkspace(
  tx: Prisma.TransactionClient,
  workspaceId: string
) {
  await tx.$queryRaw`
    SELECT id FROM "workspace"
    WHERE id = ${workspaceId}
    FOR UPDATE
  `;

  const workspace = await tx.workspace.findUnique({
    where: { id: workspaceId },
    select: {
      id: true,
      name: true,
      ownerId: true,
    },
  });

  if (!workspace) {
    throw notFound(
      "WORKSPACE_NOT_FOUND",
      "Workspace not found"
    );
  }

  return workspace;
}

async function requireManager(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  userId: string,
  role?: string
) {
  const workspace = await lockWorkspace(tx, workspaceId);

  const membership = await tx.workspaceMember.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId,
        userId,
      },
    },
  });

  const isOwner = membership?.role === "OWNER";
  const isAdmin = membership?.role === "ADMIN";

  if (!isOwner && !isAdmin) {
    throw forbidden(
      "Only workspace owners and admins can manage invitations"
    );
  }

  if (role === "ADMIN" && !isOwner) {
    throw forbidden(
      "Only workspace owners can invite an admin"
    );
  }

  return workspace;
}

async function deliverInvitation(
  email: string,
  workspaceName: string,
  inviterName: string,
  role: string,
  token: string
) {
  try {
    const template = invitationTemplate(
      workspaceName,
      inviterName,
      role,
      createInvitationUrl(token)
    );

    await sendMail({
      to: email,
      ...template,
    });
  } catch {
    throw new HttpError(
      502,
      "EMAIL_DELIVERY_FAILED",
      "Invitation saved but email delivery failed. Please resend it."
    );
  }
}

// 1. CREATE INVITATION

export async function createInvitation(
  workspaceId: string,
  userId: string,
  email: string,
  role: InvitationRole
) {
  const normalizedEmail = email.trim().toLowerCase();
  const token = generateToken();

  const result = await prisma.$transaction(async (tx) => {
    const workspace = await requireManager(
      tx,
      workspaceId,
      userId,
      role
    );

    const existingUser = await tx.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    });

    if (existingUser) {
      const membership = await tx.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId,
            userId: existingUser.id,
          },
        },
      });

      if (membership || workspace.ownerId === existingUser.id) {
        throw conflict(
          "ALREADY_MEMBER",
          "User is already a workspace member"
        );
      }
    }

    const existingInvitation = await tx.invitation.findFirst({
      where: {
        workspaceId,
        email: normalizedEmail,
        status: "PENDING",
        expiresAt: { gt: new Date() },
      },
    });

    if (existingInvitation) {
      throw conflict(
        "INVITE_ALREADY_EXISTS",
        "A pending invitation already exists"
      );
    }

    const invitation = await tx.invitation.create({
      data: {
        workspaceId,
        email: normalizedEmail,
        role,
        tokenHash: hashToken(token),
        invitedById: userId,
        expiresAt: getExpiry(),
      },
      select: invitationSelect,
    });

    return {
      invitation,
      workspaceName: workspace.name,
    };
  });

  await deliverInvitation(
    normalizedEmail,
    result.workspaceName,
    result.invitation.invitedBy?.name ?? "Taskline",
    role,
    token
  );

  return result.invitation;
}

// 2. LIST PENDING INVITATIONS

export async function listInvitations(
  workspaceId: string,
  userId: string,
  page = 1,
  pageSize = 20
) {
  return prisma.$transaction(async (tx) => {
    await requireManager(tx, workspaceId, userId);

    const where = {
      workspaceId,
      status: "PENDING" as const,
      expiresAt: { gt: new Date() },
    };

    const invitations = await tx.invitation.findMany({
      where,
      select: invitationSelect,
      orderBy: [
        { createdAt: "desc" },
        { id: "desc" },
      ],
      skip: (page - 1) * pageSize,
      take: pageSize,
    });

    const total = await tx.invitation.count({ where });

    return {
      data: invitations,
      meta: {
        page,
        pageSize,
        total,
      },
    };
  });
}

// 3. ACCEPT INVITATION

export async function acceptInvitation(
  token: string,
  userId: string
) {
  const tokenHash = hashToken(token);

  return prisma.$transaction(async (tx) => {
    const storedInvitation = await tx.invitation.findUnique({
      where: { tokenHash },
    });

    if (!storedInvitation) {
      throw notFound(
        "INVITE_NOT_FOUND",
        "Invitation not found"
      );
    }

    const workspace = await lockWorkspace(
      tx,
      storedInvitation.workspaceId
    );

    const invitation = await tx.invitation.findUnique({
      where: { tokenHash },
    });

    if (!invitation) {
      throw notFound(
        "INVITE_NOT_FOUND",
        "Invitation not found"
      );
    }

    if (invitation.status === "ACCEPTED") {
      throw conflict(
        "INVITE_USED",
        "Invitation has already been used"
      );
    }

    if (invitation.status === "REVOKED") {
      throw conflict(
        "INVITE_CANCELLED",
        "Invitation has been cancelled"
      );
    }

    if (
      invitation.status === "EXPIRED" ||
      invitation.expiresAt <= new Date()
    ) {
      throw conflict(
        "INVITE_EXPIRED",
        "Invitation has expired"
      );
    }

    const user = await tx.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
      },
    });

    if (!user) {
      throw new HttpError(
        401,
        "UNAUTHORIZED",
        "Login required"
      );
    }

    if (
      user.email.toLowerCase() !==
      invitation.email.toLowerCase()
    ) {
      throw conflict(
        "INVITE_EMAIL_MISMATCH",
        "Your email does not match the invitation"
      );
    }

    if (invitation.role === "OWNER") {
      throw forbidden("Invalid invitation role");
    }

    const existingMember = await tx.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: invitation.workspaceId,
          userId,
        },
      },
    });

    if (existingMember || workspace.ownerId === userId) {
      throw conflict(
        "ALREADY_MEMBER",
        "User is already a workspace member"
      );
    }

    const now = new Date();

    const consumed = await tx.invitation.updateMany({
      where: {
        id: invitation.id,
        tokenHash,
        status: "PENDING",
        expiresAt: { gt: now },
      },
      data: {
        status: "ACCEPTED",
        acceptedAt: now,
      },
    });

    if (consumed.count !== 1) {
      throw conflict(
        "INVITE_EXPIRED",
        "Invitation is no longer valid"
      );
    }

    const member = await tx.workspaceMember.create({
      data: {
        workspaceId: invitation.workspaceId,
        userId,
        role: invitation.role,
      },
      select: {
        id: true,
        role: true,
        joinedAt: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            avatarUrl: true,
            emailNotifications: true,
          },
        },
      },
    });

    return member;
  });
}

// 4. RESEND INVITATION

export async function resendInvitation(
  invitationId: string,
  userId: string,
  workspaceId?: string
) {
  const token = generateToken();

  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.invitation.findUnique({
      where: { id: invitationId },
    });

    if (
      !existing ||
      (workspaceId && existing.workspaceId !== workspaceId)
    ) {
      throw notFound(
        "INVITE_NOT_FOUND",
        "Invitation not found"
      );
    }

    const workspace = await requireManager(
      tx,
      existing.workspaceId,
      userId,
      existing.role
    );

    const invitation = await tx.invitation.findUnique({
      where: { id: invitationId },
    });

    if (!invitation) {
      throw notFound(
        "INVITE_NOT_FOUND",
        "Invitation not found"
      );
    }

    if (invitation.status === "ACCEPTED") {
      throw conflict(
        "INVITE_USED",
        "Invitation has already been used"
      );
    }

    if (invitation.status === "REVOKED") {
      throw conflict(
        "INVITE_CANCELLED",
        "Invitation has been cancelled"
      );
    }
    const duplicate = await tx.invitation.findFirst({
      where: {
        workspaceId: invitation.workspaceId,
        email: invitation.email,
        id: { not: invitation.id },
        status: "PENDING",
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    });

    if (duplicate) {
      throw conflict(
        "INVITE_ALREADY_EXISTS",
        "Another pending invitation already exists"
      );
    }

    const existingUser = await tx.user.findUnique({
      where: { email: invitation.email },
      select: { id: true },
    });

    if (existingUser) {
      const membership = await tx.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId: invitation.workspaceId,
            userId: existingUser.id,
          },
        },
      });

      if (membership || workspace.ownerId === existingUser.id) {
        throw conflict(
          "ALREADY_MEMBER",
          "User is already a workspace member"
        );
      }
    }
    const updated = await tx.invitation.update({
      where: { id: invitationId },
      data: {
        tokenHash: hashToken(token),
        expiresAt: getExpiry(),
        status: "PENDING",
        invitedById: userId,
      },
      select: invitationSelect,
    });

    return {
      invitation: updated,
      workspaceName: workspace.name,
    };
  });

  await deliverInvitation(
    result.invitation.email,
    result.workspaceName,
    result.invitation.invitedBy?.name ?? "Taskline",
    result.invitation.role,
    token
  );

  return result.invitation;
}

// 5. CANCEL INVITATION

export async function cancelInvitation(
  invitationId: string,
  userId: string,
  workspaceId?: string
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const existing = await tx.invitation.findUnique({
      where: { id: invitationId },
    });

    if (
      !existing ||
      (workspaceId && existing.workspaceId !== workspaceId)
    ) {
      throw notFound(
        "INVITE_NOT_FOUND",
        "Invitation not found"
      );
    }

    await requireManager(
      tx,
      existing.workspaceId,
      userId,
      existing.role
    );

    const invitation = await tx.invitation.findUnique({
      where: { id: invitationId },
    });

    if (!invitation) {
      throw notFound(
        "INVITE_NOT_FOUND",
        "Invitation not found"
      );
    }

    if (invitation.status === "ACCEPTED") {
      throw conflict(
        "INVITE_USED",
        "Invitation has already been used"
      );
    }

    if (invitation.status === "REVOKED") {
      throw conflict(
        "INVITE_CANCELLED",
        "Invitation has already been cancelled"
      );
    }

    if (
      invitation.status === "EXPIRED" ||
      invitation.expiresAt <= new Date()
    ) {
      throw conflict(
        "INVITE_EXPIRED",
        "Invitation has expired"
      );
    }

    await tx.invitation.update({
      where: { id: invitationId },
      data: {
        status: "REVOKED",
      },
    });
  });
}