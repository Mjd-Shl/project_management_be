import { RequestHandler } from "express";
import * as projectServices from "../services/project";
import {
  CreateProjectInput,
  listProjectsQuerySchema,
  UpdateProjectInput
} from "../validators/project";
import { projectAccessOf, userIdOf, workspaceRoleOf } from "../utils/locals";

type WorkspaceParams = {
  workspaceId: string;
};

type ProjectParams = {
  projectId: string;
};

export const getAllProjects: RequestHandler<WorkspaceParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { workspaceId } = req.params;
    const query = listProjectsQuerySchema.parse(req.query);

    const { items, total } = await projectServices.getAllProjects(
      workspaceId,
      userIdOf(res),
      workspaceRoleOf(res),
      query,
    );
    res.status(200).json({
      status: true,
      data: items,
      meta: { page: query.page, pageSize: query.pageSize, total },
    });
  } catch (err) {
    next(err);
  }
};

export const getProjectById: RequestHandler<ProjectParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { projectId } = req.params;
    const project = await projectServices.getProjectById(projectId, projectAccessOf(res));
    res.status(200).json({
      status: true,
      data: project,
    });
  } catch (err) {
    next(err);
  }
};

export const createProject: RequestHandler<WorkspaceParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { workspaceId } = req.params;
    const project = await projectServices.createProject(
      workspaceId,
      userIdOf(res),
      workspaceRoleOf(res),
      req.body as CreateProjectInput,
    );
    res.status(201).json({
      status: true,
      data: project,
    });
  } catch (err) {
    next(err);
  }
};

export const updateProject: RequestHandler<ProjectParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { projectId } = req.params;
    const updatedProject = await projectServices.updateProject(
      projectId,
      req.body as UpdateProjectInput,
      projectAccessOf(res),
    );
    res.status(200).json({
      status: true,
      data: updatedProject,
    });
  } catch (err) {
    next(err);
  }
};

export const deleteProject: RequestHandler<ProjectParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { projectId } = req.params;
    await projectServices.deleteProject(projectId);
    res.status(200).json({
      status: true,
      data: "Deleted Successfully",
    });
  } catch (err) {
    next(err);
  }
};

export const archiveProject: RequestHandler<ProjectParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { projectId } = req.params;
    const archivedProject = await projectServices.archiveProject(projectId, projectAccessOf(res));
    res.status(200).json({
      status: true,
      data: archivedProject,
    });
  } catch (err) {
    next(err);
  }
};

export const unarchiveProject: RequestHandler<ProjectParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { projectId } = req.params;
    const unarchivedProject = await projectServices.unarchiveProject(projectId, projectAccessOf(res));
    res.status(200).json({
      status: true,
      data: unarchivedProject,
    });
  } catch (err) {
    next(err);
  }
};
