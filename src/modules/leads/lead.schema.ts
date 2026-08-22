import { z } from "zod";

export const createLeadSchema = z.object({
  fullName: z.string().trim().min(1),
  companyName: z.string().trim().min(1),
  email: z.string().trim().email(),
  phone: z.string().trim().optional().default(""),
  projectName: z.string().trim().optional().default(""),
  serviceType: z.string().trim().min(1),
  projectStage: z.string().trim().min(1),
  budgetRange: z.string().trim().min(1),
  desiredTimeline: z.string().trim().min(1),
  priorities: z.array(z.string().trim().min(1)).default([]),
  projectGoal: z.string().trim().min(1),
  challengeDescription: z.string().trim().min(1),
  estimatedUsers: z.string().trim().optional().default(""),
  integrations: z.string().trim().optional().default(""),
  currentSystemDetails: z.string().trim().optional().default(""),
  mvpPriorities: z.string().trim().optional().default(""),
  source: z.string().trim().optional().default("landing-page"),
});

export type CreateLeadInput = z.infer<typeof createLeadSchema>;
