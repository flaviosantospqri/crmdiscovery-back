import { z } from "zod";

export const adminLoginSchema = z.object({
  username: z.string().trim().min(1),
  password: z.string().trim().min(1),
});

export const createCrmUserSchema = z.object({
  username: z.string().trim().min(3).max(80),
  email: z.string().trim().email().max(320),
  displayName: z.string().trim().min(2).max(160),
  password: z.string().min(10).max(200),
  role: z.enum(["admin", "commercial"]).default("commercial"),
});

export const crmUserActiveSchema = z.object({ isActive: z.boolean() });

export const adminLeadStatusSchema = z.enum([
  "new",
  "contacting",
  "qualified",
  "proposal_sent",
  "won",
  "lost",
]);

export const adminLeadQuerySchema = z.object({
  status: adminLeadStatusSchema.optional(),
  limit: z.coerce.number().int().positive().max(250).optional(),
});

export type AdminLoginInput = z.infer<typeof adminLoginSchema>;
export type AdminLeadStatus = z.infer<typeof adminLeadStatusSchema>;
export type AdminLeadQuery = z.infer<typeof adminLeadQuerySchema>;
