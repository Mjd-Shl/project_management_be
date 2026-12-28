import { prisma } from "../services/database";
import { conflict, notFound } from "../errors/httpError";
import { Prisma } from "../generated/prisma/client";

export const ensureTaskNotArchived = async (taskId: string, db: Prisma.TransactionClient = prisma) => {
  const task = await db.task.findUnique({
    where: {
      id: taskId,
    },
    select: {
      id: true,
      projectId: true,
      archivedAt: true,
    },
  });

  if (!task) {
    throw notFound("TASK_NOT_FOUND", "Task not found");
  }

  if (task.archivedAt !== null) {
    throw conflict("TASK_ARCHIVED", "Archived task cannot be modified");
  }

  return task;
};
