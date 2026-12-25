import { prisma } from "./database";
import { generateNKeysBetween } from "fractional-indexing";
import { conflict, notFound } from "../errors/httpError";
import type {
  CreateChecklistItemInput,
  UpdateChecklistItemInput,
} from "../validators/checklist";
import { ensureTaskNotArchived } from "../utils/ensureTaskNotArchived";

const getChecklistItem = async (id: string) => {
  const item = await prisma.checklistItem.findUnique({
    where: { id: id },
    select: { 
      id: true,
      taskId: true,
    },
  });

  if (!item) {
    throw notFound("CHECKLIST_ITEM_NOT_FOUND", "Checklist item not found");
  }
  
  const taskId = item.taskId;

  await ensureTaskNotArchived(taskId);
}

export const getChecklistItems = async (taskId: string) => {
  return prisma.checklistItem.findMany({
    where: { taskId },
    orderBy: { position: "asc" },
  });
};

export const createChecklistItem = async (
  taskId: string,
  data: CreateChecklistItemInput,
) => {

  await ensureTaskNotArchived(taskId);

  const lastItem = await prisma.checklistItem.findFirst({
    where: { taskId },
    orderBy: { position: "desc" },
    select: { position: true },
  });

  const positions = generateNKeysBetween(lastItem?.position ?? null, null, 1);

  const position = positions[0];

  if (!position) {
    throw new Error("Failed to generate checklist item position");
  }

  return prisma.checklistItem.create({
    data: {
      taskId,
      content: data.content,
      position,
    },
  });
};

export const updateChecklistItem = async (
  itemId: string,
  data: UpdateChecklistItemInput,
) => {
  await getChecklistItem(itemId);

  return prisma.checklistItem.update({
    where: { id: itemId },
    data: {
      ...(data.content !== undefined && {
        content: data.content,
      }),
      ...(data.isChecked !== undefined && {
        isChecked: data.isChecked,
      }),
    },
  });
};

export const deleteChecklistItem = async (itemId: string) => {
  await getChecklistItem(itemId);
  
  return await prisma.checklistItem.delete({
    where: { id: itemId },
  });
};

export const reorderChecklistItems = async (
  taskId: string,
  itemIds: string[],
) => {
  return prisma.$transaction(async (tx) => {
    await ensureTaskNotArchived(taskId, tx);
    const existingItems = await tx.checklistItem.findMany({
      where: { taskId },
      select: { id: true },
    });

    // The request must contain every item exactly once.
    const existingIds = existingItems.map((item) => item.id);

    if (
      itemIds.length !== existingIds.length ||
      new Set(itemIds).size !== itemIds.length ||
      !itemIds.every((id) => existingIds.includes(id))
    ) {
      throw conflict(
        "INVALID_CHECKLIST_ORDER",
        "The order must contain every checklist item exactly once",
      );
    }

    const positions = generateNKeysBetween(null, null, itemIds.length);

    if (positions.length !== itemIds.length || positions.some((p) => !p)) {
      throw new Error("Failed to generate checklist positions");
    }

    // Update positions according to the requested order.
    await Promise.all(
      itemIds.map((id, index) =>
        tx.checklistItem.update({
          where: { id },
          data: { position: positions[index]! },
        }),
      ),
    );

    return tx.checklistItem.findMany({
      where: { taskId },
      orderBy: { position: "asc" },
    });
  });
};
