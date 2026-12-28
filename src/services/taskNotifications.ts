import type { Prisma } from "../generated/prisma/client";
import { notify } from "./notification";

export async function notifyTaskAssignments(
  tx: Prisma.TransactionClient,
  taskId: string,
  actorId: string,
  newlyAssignedUserIds: readonly string[],
) {
  const task = await tx.task.findUniqueOrThrow({
    where: { id: taskId },
    select: {
      projectId: true,
      assignees: {
        where: {
          userId: {
            in: [...new Set(newlyAssignedUserIds)],
          },
        },
        select: { userId: true },
      },
    },
  });

  const ids: (string | null)[] = [];

  for (const assignee of task.assignees) {
    ids.push(
      await notify(
        {
          recipientId: assignee.userId,
          actorId,
          type: "TASK_ASSIGNED",
          projectId: task.projectId,
          taskId,
        },
        tx,
      ),
    );
  }

  return ids;
}

export async function notifyTaskComment(
  tx: Prisma.TransactionClient,
  commentId: string,
) {
  const comment = await tx.comment.findUniqueOrThrow({
    where: { id: commentId },
    select: {
      authorId: true,
      taskId: true,
      task: {
        select: {
          projectId: true,
          assignees: {
            select: { userId: true },
          },
        },
      },
    },
  });

  const ids: (string | null)[] = [];

  if (!comment.authorId) return ids;

  for (const assignee of comment.task.assignees) {
    ids.push(
      await notify(
        {
          recipientId: assignee.userId,
          actorId: comment.authorId,
          type: "COMMENT_ADDED",
          projectId: comment.task.projectId,
          taskId: comment.taskId,
          commentId,
        },
        tx,
      ),
    );
  }

  return ids;
}

export async function notifyTaskMentions(
  tx: Prisma.TransactionClient,
  commentId: string,
  newlyMentionedUserIds: readonly string[],
) {
  const comment = await tx.comment.findUniqueOrThrow({
    where: { id: commentId },
    select: {
      authorId: true,
      taskId: true,
      task: {
        select: { projectId: true },
      },
      mentions: {
        where: {
          mentionedUserId: {
            in: [...new Set(newlyMentionedUserIds)],
          },
        },
        select: { mentionedUserId: true },
      },
    },
  });

  const ids: (string | null)[] = [];

  if (!comment.authorId) return ids;

  for (const mention of comment.mentions) {
    ids.push(
      await notify(
        {
          recipientId: mention.mentionedUserId,
          actorId: comment.authorId,
          type: "MENTIONED",
          projectId: comment.task.projectId,
          taskId: comment.taskId,
          commentId,
          deduplicationKey: `MENTIONED:${mention.mentionedUserId}:${commentId}`,
        },
        tx,
      ),
    );
  }

  return ids;
}
