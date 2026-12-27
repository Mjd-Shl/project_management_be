import { z } from "zod";

export const taskChecklistParamsSchema = z.object({
  taskId: z.string().min(1),
});

export const checklistItemParamsSchema = z.object({
  taskId: z.string().min(1),
  itemId: z.string().min(1),
});


export const createChecklistItemSchema = z.object({
  content: z.string().trim().min(1).max(500),
});

export const updateChecklistItemSchema = z.object({
  content: z.string().trim().min(1).max(500).optional(),
  isChecked: z.boolean().optional(),
})
.refine(
  (data) => data.content !== undefined || data.isChecked !== undefined,
  "At least one field must be provided",
);

export const reorderChecklistSchema = z.object({
  itemIds: z.array(z.string().min(1)).min(1),
});

export type CreateChecklistItemInput = z.infer<
  typeof createChecklistItemSchema
>;
export type UpdateChecklistItemInput = z.infer<
  typeof updateChecklistItemSchema
>;
export type ReorderChecklistInput = z.infer<typeof reorderChecklistSchema>;
