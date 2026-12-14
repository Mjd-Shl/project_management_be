import { generateNKeysBetween } from "fractional-indexing";
import { conflict, prismaCode } from "../errors/httpError";
import { at } from "../utils/position";
import {
  type Access,
  type WorkspaceRole,
  canEdit,
  canManage,
  seesAllProjects,
} from "../utils/projectAccess";
import type {
  UpdateProjectInput,
  ListProjectsQuery,
  CreateProjectInput
} from "../validators/project";
import { columnsOf } from "./column";
import { prisma } from "./database";

// Every new project gets these four columns; the last one is the "done" column.
const DEFAULT_COLUMNS = [
  { name: "To do", isDone: false },
  { name: "In progress", isDone: false },
  { name: "In review", isDone: false },
  { name: "Done", isDone: true },
] as const;

const projectSelect = {
  id: true,
  workspaceId: true,
  name: true,
  key: true,
  color: true,
  description: true,
  archivedAt: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
} as const;

type ProjectRow = {
  id: string;
  workspaceId: string;
  name: string;
  key: string;
  color: string;
  description: string | null;
  archivedAt: Date | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
};

type TaskCounts = { open: number; done: number };

const taskCountsFor = async (
  projectIds: string[],
): Promise<Map<string, TaskCounts>> => {
  const result = new Map<string, TaskCounts>(
    projectIds.map((id) => [id, { open: 0, done: 0 }]),
  );
  if (projectIds.length === 0) return result;

  const [groups, doneColumns] = await Promise.all([
    prisma.task.groupBy({
      by: ["projectId", "columnId"],
      where: { projectId: { in: projectIds } },
      _count: { _all: true },
    }),
    prisma.column.findMany({
      where: { projectId: { in: projectIds }, isDone: true },
      select: { id: true },
    }),
  ]);

  const doneIds = new Set(doneColumns.map((c) => c.id));
  for (const g of groups) {
    const entry = result.get(g.projectId);
    if (!entry) continue;
    if (doneIds.has(g.columnId)) entry.done += g._count._all;
    else entry.open += g._count._all;
  }
  return result;
};

const toDto = (
  row: ProjectRow,
  access: Access,
  counts: TaskCounts | undefined,
) => ({
  ...row,
  openTasksCount: counts?.open ?? 0,
  doneTasksCount: counts?.done ?? 0,
  myRole: access.projectRole,
  permissions: { canEdit: canEdit(access), canManage: canManage(access) },
});

const present = async (row: ProjectRow, access: Access) => {
  const counts = await taskCountsFor([row.id]);
  return toDto(row, access, counts.get(row.id));
};

export const createProject = async (
  workspaceId: string,
  userId: string,
  workspaceRole: WorkspaceRole,
  data: CreateProjectInput,
) => {
  try {
    const project = await prisma.$transaction(async (tx) => {
      const positions = generateNKeysBetween(
        null,
        null,
        DEFAULT_COLUMNS.length,
      );
      const created = await tx.project.create({
        data: {
          workspaceId,
          createdById: userId,
          name: data.name,
          key: data.key,
          color: data.color,
          ...(data.description != null
            ? { description: data.description }
            : {}),
          columns: {
            create: DEFAULT_COLUMNS.map((column, index) => ({
              name: column.name,
              isDone: column.isDone,
              position: at(positions, index),
            })),
          },
        },
        select: projectSelect,
      });

      // The creator joins the project they create.
      await tx.projectMember.create({
        data: { projectId: created.id, userId, role: "ADMIN" },
      });
      return created;
    });

    const access: Access = { workspaceRole, projectRole: 'ADMIN' };
    const presented = await present(project, access);
    const columns = await columnsOf(project.id);

    return {
      ...presented,
      columns,
    };
  } catch (e) {
    // The database enforces @@unique([workspaceId, key]): the real guarantee, even under a race.
    if (prismaCode(e) === "P2002") {
      throw conflict(
        "KEY_TAKEN",
        `The key ${data.key} is already used in this workspace`,
      );
    }
    throw e;
  }
};

export const getAllProjects = async (
  workspaceId: string,
  userId: string,
  workspaceRole: WorkspaceRole,
  query: ListProjectsQuery,
) => {
  const where = {
    workspaceId,
    // ?archived=true -> archived projects only; otherwise active projects only
    archivedAt: query.archived ? { not: null } : null,
    // owners and admins see everything; everyone else only the projects they belong to
    ...(seesAllProjects({ workspaceRole })
      ? {}
      : { members: { some: { userId } } }),
  };

  const [rows, total] = await Promise.all([
    prisma.project.findMany({
      where,
      select: {
        ...projectSelect,
        members: { where: { userId }, select: { role: true } },
      },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.project.count({ where }),
  ]);

  const counts = await taskCountsFor(rows.map((p) => p.id));
  const items = rows.map(({ members, ...project }) => {
    const access: Access = {
      workspaceRole,
      projectRole: members[0]?.role ?? null,
    };
    return toDto(project, access, counts.get(project.id));
  });
  return { items, total };
};

// One project with its columns and members. Archived projects can still be read (to restore them).
export const getProjectById = async (projectId: string, access: Access) => {
  const row = await prisma.project.findUniqueOrThrow({
    where: { id: projectId },
    select: projectSelect,
  });
  const members = await prisma.projectMember.findMany({
    where: { projectId },
    select: {
      role: true,
      joinedAt: true,
      user: { select: { id: true, name: true, avatarUrl: true } },
    },
    orderBy: { joinedAt: "asc" },
  });
  return {
    ...(await present(row, access)),
    columns: await columnsOf(projectId),
    members,
  };
};

export const updateProject = async (
  projectId: string,
  data: UpdateProjectInput,
  access: Access,
) => {
  const changes: {
    name?: string;
    color?: string;
    description?: string | null;
  } = {};
  if (data.name !== undefined) changes.name = data.name;
  if (data.color !== undefined) changes.color = data.color;
  if (data.description !== undefined) changes.description = data.description;

  const row = await prisma.project.update({
    where: { id: projectId },
    data: changes,
    select: projectSelect,
  });
  return present(row, access);
};

export const archiveProject = async (projectId: string, access: Access) => {
  const row = await prisma.project.update({
    where: { id: projectId },
    data: { archivedAt: new Date() },
    select: projectSelect,
  });
  return present(row, access);
};

export const unarchiveProject = async (projectId: string, access: Access) => {
  const project = await prisma.project.findFirstOrThrow({
    where: { id: projectId },
    select: projectSelect,
  });
  
  if (!project.archivedAt) {
    throw conflict("PROJECT_NOT_ARCHIVED","Project is not archived",);
  }
  const row = await prisma.project.update({
    where: { id: projectId },
    data: { archivedAt: null },
    select: projectSelect,
  });
  return present(row, access);
};

export const deleteProject = async (projectId: string) => {
  return await prisma.project.delete({ where: { id: projectId } });  
};
