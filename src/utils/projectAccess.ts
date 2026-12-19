export type WorkspaceRole = "OWNER" | "ADMIN" | "MEMBER" | "VIEWER";
export type ProjectRole = "ADMIN" | "MEMBER" | "VIEWER";

export type Access = {
  workspaceRole: WorkspaceRole;
  projectRole: ProjectRole | null; // null = not a member of this project
};

// view = read, edit = change / archive, manage = restore / delete (owners and admins only)
export type ProjectLevel = "view" | "edit" | "manage";

export const seesAllProjects = (a: Pick<Access, "workspaceRole">): boolean =>
  a.workspaceRole === "OWNER" || a.workspaceRole === "ADMIN";

export const canView = (a: Access): boolean =>
  seesAllProjects(a) || a.projectRole !== null;

export const canEdit = (a: Access): boolean =>
  seesAllProjects(a) || a.projectRole === "ADMIN" || a.projectRole === "MEMBER";

export const canManage = (a: Access): boolean => seesAllProjects(a);

export const allows = (a: Access, level: ProjectLevel): boolean => {
  if (level === "view") return canView(a);
  if (level === "edit") return canEdit(a);
  return canManage(a);
};
