import { z } from "zod";

export const columnParamsSchema = z.object({
  projectId: z.string().min(1),
  columnId: z.string().min(1),
});

export const columnNameSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
});

export const reorderColumnsSchema = z.strictObject({
  columnIds: z.array(z.string().min(1)).min(1),
});

// DELETE /projects/:projectId/columns/:columnId?moveTasksTo=<columnId>
export const deleteColumnQuerySchema = z.object({
  moveTasksTo: z.string().min(1).optional(),
});
