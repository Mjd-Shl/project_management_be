import { z } from "zod";

export const projectMemberParamsSchema = z.object({
  projectId: z.string().min(1),
  userId: z.string().min(1),
});

export const addMemberSchema = z.object({
  userId: z.string().min(1),
  role: z.enum(["ADMIN", "MEMBER", "VIEWER"]).default("MEMBER"),
});

export const updateMemberRoleSchema = z.strictObject({
  role: z.enum(["ADMIN", "MEMBER", "VIEWER"]),
});

export type AddMemberInput = z.infer<typeof addMemberSchema>;
