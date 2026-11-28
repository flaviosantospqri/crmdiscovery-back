import { buildCollegeOutreachEmail } from "./college-outreach-email.js";
import { buildCondominiumOutreachEmail } from "./condominium-outreach-email.js";
import { buildEducationColdOutreachEmail } from "./education-cold-outreach-email.js";
import { buildWasteOutreachEmail } from "./waste-outreach-email.js";
import { buildBusinessColdOutreachEmail } from "./business-cold-outreach-email.js";

export const outreachTemplateBuilders = {
  faculdades: buildCollegeOutreachEmail,
  residuos: buildWasteOutreachEmail,
  condominios: buildCondominiumOutreachEmail,
  instituicoes_cold: buildEducationColdOutreachEmail,
  empresas_cold: buildBusinessColdOutreachEmail,
} as const;

export type OutreachTemplateKey = keyof typeof outreachTemplateBuilders;
