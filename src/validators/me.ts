import { z } from "zod";

export const updateMeSchema = z.strictObject({
  name: z.string().trim().min(1, "Name is required").optional(),
  emailNotifications: z.boolean().optional(),
});