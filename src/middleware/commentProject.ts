import type { RequestHandler } from "express";
import { badRequest, notFound } from "../errors/httpError";
import { prisma } from "../services/database";

// Resolve the project that owns a task.
export const resolveTaskProject: RequestHandler = async (req, res, next) => {
  try {
    const taskId = req.params.taskId;

    if (typeof taskId !== "string") {
      throw badRequest("INVALID_TASK_ID", "Invalid task ID");
    }

    const task = await prisma.task.findUnique({
      where: { id: taskId },
      select: { projectId: true },
    });

    if (!task) {
      throw notFound("TASK_NOT_FOUND", "Task not found");
    }

    req.params.projectId = task.projectId;

    next();
  } catch (error) {
    next(error);
  }
};

// Resolve the project that owns a comment using one database query.
export const resolveCommentProject: RequestHandler = async (req, res, next) => {
  try {
    const commentId = req.params.commentId;

    if (typeof commentId !== "string") {
      throw badRequest("INVALID_COMMENT_ID", "Invalid comment ID");
    }

    const comment = await prisma.comment.findUnique({
      where: { id: commentId },
      select: {
        taskId: true,
        task: {
          select: { projectId: true },
        },
      },
    });

    if (!comment) {
      throw notFound("COMMENT_NOT_FOUND", "Comment not found");
    }

    req.params.projectId = comment.task.projectId;
    req.params.taskId = comment.taskId;

    next();
  } catch (error) {
    next(error);
  }
};
