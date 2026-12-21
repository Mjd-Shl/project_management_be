import { z } from "zod";

export const createInvitationSchema = z.object({
  email: z.email("Invalid email address"),
  role: z.enum(["ADMIN", "MEMBER"]),
});

export const acceptInvitationSchema = z.object({
  token: z.string().min(1, "Token is required").max(512),
});

export const workspaceInvitationParamsSchema = z.object({
  workspaceId: z.string().min(1),
});

export const invitationParamsSchema = z.object({
  invitationId: z.string().min(1),
});

export const nestedInvitationParamsSchema = z.object({
  workspaceId: z.string().min(1),
  invitationId: z.string().min(1),
});

export const invitationPaginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});