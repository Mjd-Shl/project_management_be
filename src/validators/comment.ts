import { z } from "zod";

// Used by GET and POST /tasks/:taskId/comments
export const taskCommentParamsSchema = z.object({
  taskId: z.string().min(1),
});

// Used by PATCH and DELETE /comments/:commentId
export const commentParamsSchema = z.object({
  commentId: z.string().min(1),
});

export const commentBodySchema = z.strictObject({
  body: z.string().trim().min(1).max(5000),
});

export const commentQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type CommentBodyInput = z.infer<typeof commentBodySchema>;
export type CommentQueryInput = z.infer<typeof commentQuerySchema>;
