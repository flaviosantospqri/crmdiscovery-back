import { z } from "zod";

export const pipelineStages = ["new_lead", "contact_pending", "contact_made", "waiting_reply", "meeting_scheduled", "proposal_sent", "negotiation", "won", "lost"] as const;
export const qualificationStatuses = ["new", "reviewing", "qualified", "unqualified"] as const;
export const contactStatuses = ["not_contacted", "contact_made", "no_response", "responded", "meeting_scheduled", "not_interested"] as const;
export const temperatures = ["hot", "warm", "cold"] as const;
export const crmRecordTypes = ["lead", "company_target"] as const;

export const crmLeadPatchSchema = z.object({
  recordType: z.enum(crmRecordTypes).optional(),
  fullName: z.string().trim().min(1).max(160).optional(),
  companyName: z.string().trim().min(1).max(200).optional(),
  email: z.string().trim().email().max(320).or(z.literal("")).optional(),
  phone: z.string().trim().max(40).optional(),
  qualificationStatus: z.enum(qualificationStatuses).optional(),
  contactStatus: z.enum(contactStatuses).optional(),
  temperature: z.enum(temperatures).optional(),
  pipelineStage: z.enum(pipelineStages).nullable().optional(),
  ownerName: z.string().trim().max(160).optional(),
  jobTitle: z.string().trim().max(160).optional(),
  telephone: z.string().trim().max(40).optional(),
  city: z.string().trim().max(120).optional(),
  state: z.string().trim().max(40).optional(),
  estimatedValue: z.number().nonnegative().nullable().optional(),
  nextActionType: z.string().trim().max(120).nullable().optional(),
  nextActionAt: z.string().datetime().nullable().optional(),
  nextActionNote: z.string().trim().max(2000).nullable().optional(),
});

export const archiveLeadSchema = z.object({ reason: z.string().trim().max(500).optional().default("") });
export const interactionSchema = z.object({ type: z.string().trim().min(1).max(80), summary: z.string().trim().min(1).max(500), content: z.string().trim().max(10000).optional().default("") });
export const whatsappMessageSchema = z.object({ message: z.string().trim().min(1).max(5000) });
export const whatsappChatMessageSchema = z.object({ message: z.string().trim().min(1).max(5000) });
export const whatsappPresentationSchema = z.object({
  companyName: z.string().trim().min(1).max(200),
  fullName: z.string().trim().max(160).optional().default(""),
  jobTitle: z.string().trim().max(160).optional().default(""),
  segment: z.string().trim().max(120).optional().default(""),
  city: z.string().trim().max(120).optional().default(""),
  state: z.string().trim().max(40).optional().default(""),
  email: z.string().trim().max(254).optional().default(""),
  context: z.string().trim().max(1800).optional().default(""),
});
export const whatsappRemoteJidSchema = z.string().trim().min(8).max(100).regex(/^(\d{8,20}@s\.whatsapp\.net|[a-zA-Z0-9._-]{4,80}@lid)$/);
export const emailTemplateSchema = z.object({ name: z.string().trim().min(1).max(160), subject: z.string().trim().min(1).max(500), category: z.string().trim().min(1).max(80), contentHtml: z.string().trim().min(1).max(100000) });
export const campaignSchema = z.object({ leadIds: z.array(z.string().uuid()).min(1).max(1000), templateId: z.string().uuid().nullable().optional(), subject: z.string().trim().min(1).max(500), contentHtml: z.string().trim().min(1).max(100000) });
export const manualLeadSchema = z.object({
  recordType: z.enum(crmRecordTypes).optional().default("lead"),
  fullName: z.string().trim().min(1).max(160),
  companyName: z.string().trim().min(1).max(200),
  qualificationStatus: z.enum(qualificationStatuses).optional().default("new"),
  email: z.string().trim().email().max(320).or(z.literal("")).optional().default(""),
  phone: z.string().trim().max(40).optional().default(""),
  telephone: z.string().trim().max(40).optional().default(""),
  jobTitle: z.string().trim().max(160).optional().default(""),
  city: z.string().trim().max(120).optional().default(""),
  state: z.string().trim().max(40).optional().default(""),
  segment: z.string().trim().max(120).optional().default(""),
  source: z.string().trim().max(120).optional().default("Manual"),
  contactStatus: z.enum(contactStatuses).optional(),
  pipelineStage: z.enum(pipelineStages).nullable().optional(),
  researchSummary: z.string().trim().max(5000).optional(),
  researchSources: z.array(z.object({
    title: z.string().trim().max(300),
    url: z.string().url().max(2048).refine((value) => /^https?:\/\//i.test(value)),
  })).max(8).optional().default([]),
});
export const prospectingSearchSchema = z.object({
  segment: z.string().trim().min(2).max(120).default("Educação"),
  city: z.string().trim().min(2).max(120),
  ibgeCode: z.string().trim().regex(/^\d{7}$/),
  state: z.string().trim().max(40).optional().default(""),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});
export const prospectingEnrichSchema = z.object({ website: z.string().url().max(2048) });
export const prospectingQualificationSchema = z.object({
  prospectResultId: z.string().uuid().optional(),
  companyName: z.string().trim().min(2).max(200),
  segment: z.string().trim().min(2).max(120),
  city: z.string().trim().min(2).max(120),
  state: z.string().trim().max(40).default(""),
  website: z.string().url().max(2048).optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional().default(""),
  email: z.string().trim().max(254).optional().default(""),
  cnpj: z.string().trim().max(24).optional().default(""),
  publicDecisionMakers: z.array(z.object({
    name: z.string().trim().max(160),
    title: z.string().trim().max(160).default(""),
    joinedAt: z.string().trim().max(20).default(""),
  })).max(15).optional().default([]),
  sourceTitle: z.string().trim().max(300).optional().default(""),
  sourceUrl: z.string().url().max(2048).optional().or(z.literal("")),
  sourceExcerpt: z.string().trim().max(10000).optional().default(""),
});
export const prospectingResultAddedSchema = z.object({
  leadId: z.string().uuid(),
  destination: z.enum(["leads", "pipeline", "companies"]),
});
