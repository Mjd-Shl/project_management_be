import { z } from "zod";
import { hexColour } from "./common";

export const workspaceLabelParamsSchema = z.object({
  workspaceId: z.string().min(1),
});

export const labelParamsSchema = z.object({
  labelId: z.string().min(1),
});

export const taskLabelParamsSchema = z.object({
  taskId: z.string().min(1),
  labelId: z.string().min(1),
});

export const createLabelSchema = z.object({
  name: z.string().trim().min(1).max(50),
  color: hexColour,
});

export const updateLabelSchema = z
  .object({
    name: z.string().trim().min(1).max(50).optional(),
    color: hexColour.optional(),
  })
  .refine(
    (data) => data.name !== undefined || data.color !== undefined,
    "At least one field must be provided",
  );

export type CreateLabelInput = z.infer<typeof createLabelSchema>;
export type UpdateLabelInput = z.infer<typeof updateLabelSchema>;
