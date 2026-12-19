import { z } from "zod";

//Request body schemas
export const createWorkspaceSchema = z.object({
  name: z.string().trim().min(1).max(100),
});

export const updateWorkspaceSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "Send at least one field to change",
  });

//Query schemas

export const listWorkspacesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const listWorkspaceMembersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

//URL parameter schemas

export const workspaceParamsSchema = z.object({
  workspaceId: z.string().min(1),
});

export const workspaceMemberParamsSchema = z.object({
  workspaceId: z.string().min(1),
  memberId: z.string().min(1),
});

export const updateWorkspaceMemberRoleSchema = z.object({
  role: z.enum(["OWNER", "ADMIN", "MEMBER", "VIEWER"]),
});

//Inferred TypeScript types

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;

export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>;

export type ListWorkspacesQuery = z.infer<typeof listWorkspacesQuerySchema>;

export type ListWorkspaceMembersQuery = z.infer<
  typeof listWorkspaceMembersQuerySchema
>;

export type UpdateWorkspaceMemberRoleInput = z.infer<
  typeof updateWorkspaceMemberRoleSchema
>;
