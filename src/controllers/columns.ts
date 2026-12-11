import type { RequestHandler } from "express";
import * as columnServices from "../services/column";
import { deleteColumnQuerySchema } from "../validators/column";
import { userIdOf } from "../utils/locals";

type ProjectParams = {
  projectId: string;
};

type ColumnParams = {
  projectId: string;
  columnId: string;
};

export const getColumns: RequestHandler<ProjectParams> = async (
  req,
  res,
  next,
) => {
  try {
    const columns = await columnServices.listColumns(req.params.projectId);
    res.status(200).json({ status: true, data: columns });
  } catch (err) {
    next(err);
  }
};

export const addColumn: RequestHandler<ProjectParams> = async (
  req,
  res,
  next,
) => {
  try {
    const column = await columnServices.addColumn(
      req.params.projectId,
      (req.body as { name: string }).name,
    );
    res.status(201).json({ status: true, data: column });
  } catch (err) {
    next(err);
  }
};

export const reorderColumns: RequestHandler<ProjectParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { columnIds } = req.body as { columnIds: string[] };
    const columns = await columnServices.reorderColumns(
      req.params.projectId,
      columnIds,
    );
    res.status(200).json({ status: true, data: columns });
  } catch (err) {
    next(err);
  }
};

export const renameColumn: RequestHandler<ColumnParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { projectId, columnId } = req.params;
    const column = await columnServices.renameColumn(
      projectId,
      columnId,
      (req.body as { name: string }).name,
    );
    res.status(200).json({ status: true, data: column });
  } catch (err) {
    next(err);
  }
};

export const deleteColumn: RequestHandler<ColumnParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { projectId, columnId } = req.params;
    const { moveTasksTo } = deleteColumnQuerySchema.parse(req.query);
    await columnServices.deleteColumn(
      projectId,
      columnId,
      moveTasksTo,
      userIdOf(res),
    );
    res.status(200).json({ status: true, data: "Deleted Successfully" });
  } catch (err) {
    next(err);
  }
};
