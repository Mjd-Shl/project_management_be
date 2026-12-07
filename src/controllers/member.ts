import type { RequestHandler } from "express";
import * as memberServices from "../services/member";
import { projectOf } from "../utils/locals";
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
    res.status(200).json({ status: true, data: members });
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
    const member = await memberServices.addMember(
      projectOf(res),
      req.body as AddMemberInput,
    );
    res.status(201).json({ status: true, data: member });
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
    await memberServices.removeMember(projectId, userId);
    res.status(200).json({ status: true, data: "Deleted Successfully" });
  } catch (err) {
    next(err);
  }
};
