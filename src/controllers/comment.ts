import type { RequestHandler } from "express";
import * as commentServices from "../services/comment";
import { projectAccessOf, userIdOf } from "../utils/locals";
import type {
  CommentBodyInput,
  CommentQueryInput,
} from "../validators/comment";

type TaskParams = {
  taskId: string;
  projectId: string;
};

type CommentParams = {
  commentId: string;
  taskId: string;
  projectId: string;
};

export const getTaskComments: RequestHandler<TaskParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { page, pageSize } = res.locals.validated as CommentQueryInput;

    const result = await commentServices.listComments(
      req.params.taskId,
      page,
      pageSize,
    );

    res.status(200).json({
      data: result.comments,
      meta: result.meta,
    });
  } catch (err) {
    next(err);
  }
};

export const createTaskComment: RequestHandler<TaskParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { body } = res.locals.validated as CommentBodyInput;

    const comment = await commentServices.createComment(
      req.params.taskId,
      req.params.projectId,
      userIdOf(res),
      body,
    );

    res.status(201).json({ data: comment });
  } catch (err) {
    next(err);
  }
};

export const updateComment: RequestHandler<CommentParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { body } = res.locals.validated as CommentBodyInput;

    const comment = await commentServices.updateComment(
      req.params.commentId,
      userIdOf(res),
      body,
    );

    res.status(200).json({ data: comment });
  } catch (err) {
    next(err);
  }
};

export const deleteComment: RequestHandler<CommentParams> = async (
  req,
  res,
  next,
) => {
  try {
    const result = await commentServices.deleteComment(
      req.params.commentId,
      userIdOf(res),
      projectAccessOf(res),
    );

    res.status(200).json({ data: result });
  } catch (err) {
    next(err);
  }
};
