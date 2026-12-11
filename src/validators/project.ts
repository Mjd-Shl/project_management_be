import { z } from "zod";
import { hexColour, PROJECT_KEY } from "./common";

export const workspaceParamsSchema = z.strictObject({
  workspaceId: z.string().min(1),
});

export const projectParamsSchema = z.strictObject({
  projectId: z.string().min(1),
});

const projectName = z.string().trim().min(2).max(100);

export const createProjectSchema = z
  .strictObject({
    name: projectName,
    key: z.string().regex(PROJECT_KEY, "Key must be 2-5 capital letters (A-Z)"),
    color: hexColour,
    description: z.string().trim().max(2000).nullish(),
  })

export const updateProjectSchema = z
  .strictObject({
    name: projectName.optional(),
    color: hexColour.optional(),
    description: z.string().trim().max(2000).nullable().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: "Send at least one field to change",
  });

// GET /workspaces/:workspaceId/projects?page=1&pageSize=20&archived=false
export const listProjectsQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  archived: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
});

export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;
export type ListProjectsQuery = z.infer<typeof listProjectsQuerySchema>;
