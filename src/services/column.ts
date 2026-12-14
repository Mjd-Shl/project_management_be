import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import {
  badRequest,
  conflict,
  notFound,
  prismaCode,
} from "../errors/httpError";
import { at, byPosition, lastPosition } from "../utils/position";
import { prisma } from "./database";

export const columnSelect = {
  id: true,
  name: true,
  position: true,
  isDone: true,
  projectId: true,
  createdAt: true,
  updatedAt: true,
} as const;

export const columnsOf = async (projectId: string) => {
  const columns = await prisma.column.findMany({
    where: { projectId },
    select: columnSelect,
  });
  return columns.sort(byPosition);
};

export const listColumns = columnsOf;

export const addColumn = async (projectId: string, name: string) => {
  // New columns go at the end: a key after the largest existing one.
  const existing = await prisma.column.findMany({
    where: { projectId },
    select: { position: true },
  });
  const position = generateKeyBetween(lastPosition(existing), null);
  return prisma.column.create({
    data: { projectId, name, position },
    select: columnSelect,
  });
};

export const renameColumn = async (
  projectId: string,
  columnId: string,
  name: string,
) => {
  const column = await prisma.column.findFirst({
    where: { id: columnId, projectId },
    select: { id: true },
  });
  if (!column) throw notFound("COLUMN_NOT_FOUND", "Column not found");
  // The done column may be renamed too; only deleting it is forbidden.
  return prisma.column.update({
    where: { id: columnId },
    data: { name },
    select: columnSelect,
  });
};

/** `columnIds` = every column of the project, in the new order. */
export const reorderColumns = async (
  projectId: string,
  columnIds: string[],
) => {
  const existing = await prisma.column.findMany({
    where: { projectId },
    select: { id: true },
  });
  const existingIds = new Set(existing.map((c) => c.id));
  const sent = new Set(columnIds);
  const valid =
    sent.size === columnIds.length && // no duplicates
    columnIds.length === existingIds.size && // none missing
    columnIds.every((id) => existingIds.has(id)); // none from another project
  if (!valid) {
    throw badRequest(
      "INVALID_COLUMN_ORDER",
      "columnIds must list every column of the project exactly once",
    );
  }

  const keys = generateNKeysBetween(null, null, columnIds.length);
  await prisma.$transaction(
    columnIds.map((id, i) =>
      prisma.column.update({ where: { id }, data: { position: at(keys, i) } }),
    ),
  );
  return columnsOf(projectId);
};

export const deleteColumn = async (
  projectId: string,
  columnId: string,
  moveTasksTo: string | undefined,
  userId: string,
): Promise<void> => {
  try {
    // One transaction: if anything fails (including the final delete), the tasks are not moved either.
    await prisma.$transaction(
      async (tx) => {
        const column = await tx.column.findFirst({
          where: { id: columnId, projectId },
        });
        if (!column) throw notFound("COLUMN_NOT_FOUND", "Column not found");
        if (column.isDone) {
          throw conflict(
            "DONE_COLUMN_UNDELETABLE",
            "The done column can be renamed or moved, but not deleted",
          );
        }

        const taskCount = await tx.task.count({
          where: {
            columnId,
            projectId,
          },
        });

        if (taskCount > 0 && !moveTasksTo) {
          throw conflict(
            "COLUMN_HAS_TASKS",
            "Cannot delete a column that contains tasks",
          );
        }
        
        const tasks = await tx.task.findMany({
          where: { columnId },
          select: { id: true, position: true },
        });

        if (tasks.length > 0) {
          if (!moveTasksTo) {
            throw conflict(
              "MOVE_TARGET_REQUIRED",
              `This column has ${tasks.length} task(s). Pass moveTasksTo=<columnId> to move them first.`,
            );
          }
          if (moveTasksTo === columnId) {
            throw badRequest(
              "INVALID_MOVE_TARGET",
              "moveTasksTo must be a different column",
            );
          }
          const target = await tx.column.findFirst({
            where: { id: moveTasksTo, projectId },
          });
          if (!target) {
            throw badRequest(
              "INVALID_MOVE_TARGET",
              "moveTasksTo must be a column of this project",
            );
          }

          // Append the moved tasks after the target's last task, keeping their relative order.
          const targetTasks = await tx.task.findMany({
            where: { columnId: target.id },
            select: { position: true },
          });
          const keys = generateNKeysBetween(
            lastPosition(targetTasks),
            null,
            tasks.length,
          );
          const now = new Date();
          await Promise.all(
            [...tasks].sort(byPosition).map((task, i) =>
              tx.task.updateMany({
                where: { id: task.id },
                data: {
                  columnId: target.id,
                  position: at(keys, i),
                  // entering a done column completes the task (same rule as the move endpoint)
                  ...(target.isDone
                    ? { completedAt: now, completedById: userId }
                    : {}),
                },
              }),
            ),
          );
        }

        await tx.column.delete({ where: { id: columnId } });
      },
      { timeout: 30_000 }, // moving thousands of tasks can take longer than the 5 s default
    );
  } catch (e) {
    // Someone added a task to this column while we were deleting it: the foreign key stops us.
    if (prismaCode(e) === "P2003") {
      throw conflict(
        "COLUMN_NOT_EMPTY",
        "The column received new tasks. Try again with moveTasksTo.",
      );
    }
    throw e;
  }
};
