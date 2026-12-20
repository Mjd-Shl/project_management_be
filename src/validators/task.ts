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
  priority: z.enum(TaskPriority),
  dueDate: z.coerce.date().optional(),
  columnId: z.string().min(1),
});

export const updateTaskSchema = z.object({
    title: title.optional(),
    description: z.string().trim().max(5000).optional(),
    priority: z.enum(TaskPriority).optional(),
    dueDate: z.coerce.date().optional(),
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
});

export type CreateTaskInput = z.infer<typeof addTaskSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;
export type ListTasksQuery = z.infer<typeof listTasksQuery>;
