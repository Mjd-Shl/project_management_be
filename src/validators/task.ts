import { z } from "zod";
import { TaskPriority } from "../generated/prisma/enums";

export const projectTasksParamsSchema = z.object({
  projectId: z.string().min(1),
});

export const taskIdParamsSchema = z.object({
  taskId: z.string().min(1),
});

export const taskReferenceParamsSchema = z.object({
  ref: z.string().regex(/^[A-Z]{2,5}-\d+$/),
});

export const taskAssigneeParamsSchema = z.object({
  taskId: z.string().min(1),
  userId: z.string().min(1),
});

const title = z.string().trim().min(2).max(200);

export const addTaskSchema = z.object({
  title: title,
  description: z.string().trim().max(5000).nullish(),
  priority: z.enum(TaskPriority).optional(),
  dueDate: z.coerce.date().nullish(),
  columnId: z.string().min(1),
});

export const updateTaskSchema = z
  .object({
    title: title.optional(),
    description: z.string().trim().max(5000).nullish(),
    priority: z.enum(TaskPriority).optional(),
    dueDate: z.coerce.date().nullish(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "At least one field must be provided",
  });

export const listTasksQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  archived: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  columnId: z.string().min(1).optional(),
  assigneeId: z.string().min(1).optional(),
  priority: z.nativeEnum(TaskPriority).optional(),
  search: z.string().trim().min(1).optional(),
  sortBy: z
    .enum([
      "createdAt",
      "updatedAt",
      "dueDate",
      "title",
      "priority",
      "position",
    ])
    .default("position"),
  sortOrder: z.enum(["asc", "desc"]).default("asc"),
});

export const moveTaskSchema = z.object({
  columnId: z.string().min(1),
  beforeId: z.string().min(1).nullish(),
  afterId: z.string().min(1).nullish(),
});

export type CreateTaskInput = z.infer<typeof addTaskSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;
export type ListTasksQuery = z.infer<typeof listTasksQuery>;
export type MoveTaskInput = z.infer<typeof moveTaskSchema>;
