import { prisma } from "./database";
import { forbidden, notFound, prismaCode } from "../errors/httpError";
import type { Access } from "../utils/projectAccess";
import { notifyTaskMentions, notifyTaskComment } from "./taskNotifications";
import { sendNotificationEmails } from "./notification";
import { ensureTaskNotArchived } from "../utils/ensureTaskNotArchived";

// Extract mentioned user IDs from the comment body.
const extractMentionedUserIds = (body: string): string[] => {
  const mentionRegex = /@\[(.*?)\]\(([^)]+)\)/g;
  const userIds = new Set<string>();

  let match: RegExpExecArray | null;

  while ((match = mentionRegex.exec(body)) !== null) {
    const userId = match[2]?.trim();

    if (userId) {
      userIds.add(userId);
    }
  }

  return [...userIds];
};

// Keep only users who belong to this project.
const getValidMentionedUserIds = async (
  projectId: string,
  mentionedUserIds: string[],
): Promise<string[]> => {
  if (mentionedUserIds.length === 0) return [];

  const members = await prisma.projectMember.findMany({
    where: {
      projectId,
      userId: { in: mentionedUserIds },
    },
    select: { userId: true },
  });

  return members.map((member) => member.userId);
};

// List comments for a task with chronological ordering and pagination.
export const listComments = async (
  taskId: string,
  page: number,
  pageSize: number,
) => {
  const skip = (page - 1) * pageSize;

  const [comments, total] = await prisma.$transaction([
    prisma.comment.findMany({
      where: { taskId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      skip,
      take: pageSize,
    }),
    prisma.comment.count({
      where: { taskId },
    }),
  ]);

  return {
    comments,
    meta: { page, pageSize, total },
  };
};

// Create a comment and notify newly mentioned project members.
export const createComment = async (
  taskId: string,
  projectId: string,
  authorId: string,
  body: string,
) => {
  await ensureTaskNotArchived(taskId);

  const mentionedUserIds = extractMentionedUserIds(body);

  const validUserIds = await getValidMentionedUserIds(
    projectId,
    mentionedUserIds,
  );

  const { comment, notificationIds } = await prisma.$transaction(async (tx) => {
    const comment = await tx.comment.create({
      data: {
        taskId,
        authorId,
        body,
        mentions: {
          create: validUserIds.map((userId) => ({
            mentionedUserId: userId,
          })),
        },
      },
      select: {
        id: true,
        taskId: true,
        authorId: true,
        body: true,
        createdAt: true,
        editedAt: true,
      },
    });

    const mentionNotificationIds = await notifyTaskMentions(
      tx,
      comment.id,
      validUserIds,
    );

    const commentNotificationIds = await notifyTaskComment(tx, comment.id);

    const notificationIds = [
      ...mentionNotificationIds,
      ...commentNotificationIds,
    ];

    return { comment, notificationIds };
  });

  //send emails only after the transaction commits
  await sendNotificationEmails(notificationIds);

  return comment;
};

// Update a comment, replace its mentions, and notify newly mentioned users.
export const updateComment = async (
  commentId: string,
  userId: string,
  body: string,
) => {
  const existingComment = await prisma.comment.findUnique({
    where: { id: commentId },
    include: {
      task: {
        select: { projectId: true },
      },
      mentions: {
        select: { mentionedUserId: true },
      },
    },
  });

  if (!existingComment) {
    throw notFound("COMMENT_NOT_FOUND", "Comment not found");
  }

  if (existingComment.authorId !== userId) {
    throw forbidden("You are not allowed to edit this comment");
  }

  await ensureTaskNotArchived(existingComment.taskId);

  const mentionedUserIds = extractMentionedUserIds(body);

  const validUserIds = await getValidMentionedUserIds(
    existingComment.task.projectId,
    mentionedUserIds,
  );

  const previousMentionIds = new Set(
    existingComment.mentions.map((mention) => mention.mentionedUserId),
  );

  const newlyMentionedUserIds = validUserIds.filter(
    (mentionedUserId) => !previousMentionIds.has(mentionedUserId),
  );

  const { updatedComment, notificationIds } = await prisma.$transaction(
    async (tx) => {
      const updatedComment = await tx.comment.update({
        where: { id: commentId },
        data: {
          body,
          editedAt: new Date(),
          mentions: {
            deleteMany: {},
            create: validUserIds.map((mentionedUserId) => ({
              mentionedUserId,
            })),
          },
        },
        select: {
          id: true,
          taskId: true,
          authorId: true,
          body: true,
          createdAt: true,
          editedAt: true,
        },
      });

      const notificationIds = await notifyTaskMentions(
        tx,
        updatedComment.id,
        newlyMentionedUserIds,
      );

      return { updatedComment, notificationIds };
    },
  );

  //send emails only after the transaction commits
  await sendNotificationEmails(notificationIds);

  return updatedComment;
};

// Delete a comment if the user is its author or an administrator.
export const deleteComment = async (
  commentId: string,
  userId: string,
  access: Access,
) => {
  const comment = await prisma.comment.findUnique({
    where: { id: commentId },
    select: {
      id: true,
      authorId: true,
      taskId: true,
    },
  });

  if (!comment) {
    throw notFound("COMMENT_NOT_FOUND", "Comment not found");
  }

  const isAuthor = comment.authorId === userId;
  const isProjectAdmin = access.projectRole === "ADMIN";

  const isWorkspaceAdmin =
    access.workspaceRole === "ADMIN" || access.workspaceRole === "OWNER";

  if (!isAuthor && !isProjectAdmin && !isWorkspaceAdmin) {
    throw forbidden("You are not allowed to delete this comment");
  }

  await ensureTaskNotArchived(comment.taskId);

  try {
    await prisma.comment.delete({
      where: { id: commentId },
    });
  } catch (error) {
    if (prismaCode(error) === "P2025") {
      throw notFound("COMMENT_NOT_FOUND", "Comment not found");
    }

    throw error;
  }

  return {
    message: "Comment deleted successfully",
  };
};
