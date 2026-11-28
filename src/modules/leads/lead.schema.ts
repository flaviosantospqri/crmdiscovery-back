import { z } from "zod";

export const createLeadSchema = z.object({
  fullName: z.string().trim().min(1),
  companyName: z.string().trim().optional().default(""),
  email: z.string().trim().email().or(z.literal("")).optional().default(""),
  phone: z.string().trim().min(1),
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
  source: z.string().trim().optional().default("Landing Page Discovery"),
  conversionType: z.enum(["Solicitação de orçamento", "Conversa gratuita"]).default("Solicitação de orçamento"),
  landingUrl: z.string().trim().url().optional().or(z.literal("")).default(""),
  utmSource: z.string().trim().optional().default(""),
  utmMedium: z.string().trim().optional().default(""),
  utmCampaign: z.string().trim().optional().default(""),
  utmTerm: z.string().trim().optional().default(""),
  utmContent: z.string().trim().optional().default(""),
  gclid: z.string().trim().optional().default(""),
  referrer: z.string().trim().optional().default(""),
});

export type CreateLeadInput = z.infer<typeof createLeadSchema>;
