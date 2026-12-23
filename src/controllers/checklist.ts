import type { RequestHandler } from "express";
import * as checklistServices from "../services/checklist";
import {
  CreateChecklistItemInput,
  ReorderChecklistInput,
  UpdateChecklistItemInput,
} from "../validators/checklist";

type TaskParams = {
  taskId: string;
};

type ItemParams = {
  itemId: string;
};

export const getChecklistItems: RequestHandler<TaskParams> = async (
  req,
  res,
  next,
) => {
  try {
    const taskId = req.params.taskId;
    const items = await checklistServices.getChecklistItems(taskId);

    res.status(200).json({ data: items });
  } catch (error) {
    next(error);
  }
};

export const createChecklistItem: RequestHandler<TaskParams> = async (
  req,
  res,
  next,
) => {
  try {
    const taskId = req.params.taskId;

    const item = await checklistServices.createChecklistItem(
      taskId, 
      res.locals.validated as CreateChecklistItemInput
    );

    res.status(201).json({ data: item });
  } catch (error) {
    next(error);
  }
};

export const updateChecklistItem: RequestHandler<ItemParams> = async (
  req,
  res,
  next,
) => {
  try {
    const itemId = req.params.itemId;

    const item = await checklistServices.updateChecklistItem(
      itemId, 
      res.locals.validated as UpdateChecklistItemInput
    );

    res.status(200).json({ data: item });
  } catch (error) {
    next(error);
  }
};

export const deleteChecklistItem: RequestHandler<ItemParams> = async (
  req,
  res,
  next,
) => {
  try {
    const itemId = req.params.itemId;
    await checklistServices.deleteChecklistItem(itemId);

    res.status(200).json({ data: "Checklist item deleted successfully" });
  } catch (error) {
    next(error);
  }
};

export const reorderChecklistItems: RequestHandler<TaskParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { itemIds } = res.locals.validated as ReorderChecklistInput;
    const taskId = req.params.taskId;

    const items = await checklistServices.reorderChecklistItems(
      taskId,
      itemIds,
    );

    res.status(200).json({ data: items });
  } catch (error) {
    next(error);
  }
};
