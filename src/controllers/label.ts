import type { RequestHandler } from "express";
import * as labelServices from "../services/label";
import { createLabelSchema, UpdateLabelInput } from "../validators/label";

type WorkspaceParams = {
  workspaceId: string;
};

type LabelParams = {
  labelId: string;
};

type TaskLabelParams = {
  taskId: string;
  labelId: string;
};

export const getWorkspaceLabels: RequestHandler<WorkspaceParams> = async (
  req,
  res,
  next,
) => {
  try {
    const workspaceId = req.params.workspaceId;
    const labels = await labelServices.getWorkspaceLabels(workspaceId);

    res.status(200).json({ data: labels });
  } catch (error) {
    next(error);
  }
};

export const createLabel: RequestHandler<WorkspaceParams> = async (
  req,
  res,
  next,
) => {
  try {
    const workspaceId = req.params.workspaceId;
     const data = createLabelSchema.parse(req.body);
    const label = await labelServices.createLabel(
      workspaceId,
      data
    );

    res.status(201).json({ data: label });
  } catch (error) {
    next(error);
  }
};

export const updateLabel: RequestHandler<LabelParams> = async (
  req,
  res,
  next,
) => {
  try {
    const labelId = req.params.labelId;
    const label = await labelServices.updateLabel(
      labelId,
      res.locals.validated as UpdateLabelInput,
    );

    res.status(200).json({ data: label });
  } catch (error) {
    next(error);
  }
};

export const deleteLabel: RequestHandler<LabelParams> = async (
  req,
  res,
  next,
) => {
  try {
    const labelId = req.params.labelId;
    await labelServices.deleteLabel(labelId);
    res.status(200).json({ data: { message: "Label deleted successfully" } });
  } catch (error) {
    next(error);
  }
};

export const attachLabelToTask: RequestHandler<TaskLabelParams> = async (
  req,
  res,
  next,
) => {
  try {
    const taskId = req.params.taskId;
    const labelId = req.params.labelId;
    const result = await labelServices.attachLabelToTask(taskId, labelId);

    res.status(201).json({ data: result });
  } catch (error) {
    next(error);
  }
};

export const removeLabelFromTask: RequestHandler<TaskLabelParams> = async (
  req,
  res,
  next,
) => {
  try {
    const taskId = req.params.taskId;
    const labelId = req.params.labelId;
    const result = await labelServices.removeLabelFromTask(taskId, labelId);

    res.status(200).json({ data: result });
  } catch (error) {
    next(error);
  }
};
