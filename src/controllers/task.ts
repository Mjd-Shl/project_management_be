import { RequestHandler } from "express";
import * as taskServices from "../services/task";
import {
  CreateTaskInput,
  ListTasksQuery,
  MoveTaskInput,
  UpdateTaskInput,
} from "../validators/task";
import { userIdOf } from "../utils/locals";

type ProjectTasksParams = {
  projectId: string;
};

type TaskParams = {
  taskId: string;
};

type TaskReferenceParams = {
  projectId: string;
  ref: string;
};

type TaskAssigneeParams = {
  taskId: string;
  userId: string;
};

export const getAllTasks: RequestHandler<ProjectTasksParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { projectId } = req.params;
    const query = res.locals.validated as ListTasksQuery;
    const { data, meta } = await taskServices.getAllTasks(projectId, query);

    res.status(200).json({
      data,
      meta,
    });
  } catch (error) {
    next(error);
  }
};

export const getTaskById: RequestHandler<TaskParams> = async (
  req,
  res,
  next,
) => {
  try {
    const task = await taskServices.getTaskById(req.params.taskId);

    res.status(200).json({
      data: task,
    });
  } catch (error) {
    next(error);
  }
};

export const getTaskByReference: RequestHandler<TaskReferenceParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { projectId, ref } = req.params;
    const task = await taskServices.getTaskByReference(projectId, ref);
    res.status(200).json({
      data: task,
    });
  } catch (error) {
    next(error);
  }
};

export const createTask: RequestHandler<ProjectTasksParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { projectId } = req.params;
    const task = await taskServices.createTask(
      projectId,
      userIdOf(res),
      res.locals.validated as CreateTaskInput,
    );

    res.status(201).json({
      data: task,
    });
  } catch (error) {
    next(error);
  }
};

export const updateTask: RequestHandler<TaskParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { taskId } = req.params;
    const updatedTask = await taskServices.updateTask(
      taskId,
      res.locals.validated as UpdateTaskInput,
    );
    res.status(200).json({
      data: updatedTask,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteTask: RequestHandler<TaskParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { taskId } = req.params;
    await taskServices.deleteTask(taskId);
    res.status(200).json({
      data: { message: "Task deleted successfully" },
    });
  } catch (error) {
    next(error);
  }
};

export const archiveTask: RequestHandler<TaskParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { taskId } = req.params;
    const task = await taskServices.archiveTask(taskId);

    res.status(200).json({
      data: task,
    });
  } catch (error) {
    next(error);
  }
};

export const restoreTask: RequestHandler<TaskParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { taskId } = req.params;
    const task = await taskServices.restoreTask(taskId);

    res.status(200).json({
      data: task,
    });
  } catch (error) {
    next(error);
  }
};

export const assignTask: RequestHandler<TaskAssigneeParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { taskId, userId } = req.params;
    const task = await taskServices.assignTask(taskId, userId, userIdOf(res));

    res.status(200).json({
      data: task,
    });
  } catch (error) {
    next(error);
  }
};

export const unassignTask: RequestHandler<TaskAssigneeParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { taskId, userId } = req.params;
    const task = await taskServices.unassignTask(taskId, userId);

    res.status(200).json({
      data: task,
    });
  } catch (error) {
    next(error);
  }
};

export const moveTask: RequestHandler<TaskParams> = async (req, res, next) => {
  try {
    const { taskId } = req.params;
    const task = await taskServices.moveTask(
      taskId,
      userIdOf(res),
      res.locals.validated as MoveTaskInput,
    );

    return res.status(200).json({
      data: task,
    });
  } catch (error) {
    next(error);
  }
};
