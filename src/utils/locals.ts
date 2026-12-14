import type { Response } from "express";
import { HttpError } from "../errors/httpError";
import type { Access, WorkspaceRole } from "./projectAccess";

export type ProjectSummary = {
  id: string;
  workspaceId: string;
  key: string;
  archivedAt: Date | null;
};

export function userIdOf(res: Response): string {
  const id: unknown = res.locals["userId"];
  if (typeof id !== "string" || id === "") {
    throw new HttpError(401, "UNAUTHORIZED", "Login required");
  }
  return id;
}

// Set by requireWorkspaceAccess. 
export function workspaceRoleOf(res: Response): WorkspaceRole {
  const role = res.locals["workspaceRole"] as WorkspaceRole | undefined;
  if (!role) throw new Error("requireWorkspaceAccess is missing on this route");
  return role;
}

// Set by requireProjectAccess. 
export function projectOf(res: Response): ProjectSummary {
  const project = res.locals["project"] as ProjectSummary | undefined;
  if (!project)
    throw new Error("requireProjectAccess is missing on this route");
  return project;
}

// Set by requireProjectAccess. 
export function projectAccessOf(res: Response): Access {
  const access = res.locals["projectAccess"] as Access | undefined;
  if (!access) throw new Error("requireProjectAccess is missing on this route");
  return access;
}
