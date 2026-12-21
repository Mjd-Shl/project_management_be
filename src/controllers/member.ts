import type { RequestHandler } from "express";
import * as memberServices from "../services/member";
import { projectAccessOf, projectOf, userIdOf } from "../utils/locals";
import { AddMemberInput } from "../validators/member";

type ProjectParams = {
  projectId: string;
};

type ProjectMemberParams = {
  projectId: string;
  userId: string;
};

export const getMembers: RequestHandler<ProjectParams> = async (
  req,
  res,
  next,
) => {
  try {
    const members = await memberServices.listMembers(req.params.projectId);
    res.status(200).json({ data: members });
  } catch (err) {
    next(err);
  }
};

export const addMember: RequestHandler<ProjectParams> = async (
  req,
  res,
  next,
) => {
  try {
    const access = projectAccessOf(res);

    const member = await memberServices.addMember(
      projectOf(res),
      req.body as AddMemberInput,
      access.projectRole,
    );
    res.status(201).json({ data: member });
  } catch (err) {
    next(err);
  }
};

export const removeMember: RequestHandler<ProjectMemberParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { projectId, userId } = req.params;
    const access = projectAccessOf(res);
    await memberServices.removeMember(projectId, userId, access.projectRole);
    res.status(200).json({
      data: { message: "Member removed successfully" },
    });
  } catch (err) {
    next(err);
  }
};

export const updateMemberRole: RequestHandler<ProjectMemberParams> = async (
  req,
  res,
  next,
) => {
  try {
    const { projectId, userId } = req.params;

    const updatedMember = await memberServices.updateMemberRole(
      projectId,
      userId,
      req.body.role,
      userIdOf(res),
      projectAccessOf(res),
    );

    res.status(200).json({ data: updatedMember });
  } catch (error) {
    next(error);
  }
};
