import { notifyInternalLeadEmail, sendLeadAutoReply } from "../../integrations/email.js";
import { notifyWhatsappGroup } from "../../integrations/whatsapp.js";
import { insertLead, insertLeadNotificationLog, type LeadRecord } from "./lead.repository.js";
import { pool } from "../../db/pool.js";
import type { CreateLeadInput } from "./lead.schema.js";

export async function createLead(input: CreateLeadInput): Promise<{
  lead: LeadRecord;
  notificationStatus: "sent" | "skipped" | "failed";
  emailNotificationStatus: "sent" | "skipped" | "failed";
  autoReplyStatus: "sent" | "skipped" | "failed";
}> {
  const lead = await insertLead(input);
  await pool.query(
    `INSERT INTO crm_interactions (lead_id, type, summary, owner_name) VALUES ($1, 'lead_created', 'Lead recebido pela landing page', 'Sistema')`,
    [lead.id],
  );
  const [whatsappNotification, emailNotification, autoReplyNotification] = await Promise.all([
    notifyWhatsappGroup(lead),
    notifyInternalLeadEmail(lead),
    sendLeadAutoReply(lead),
  ]);

  await insertLeadNotificationLog({
    leadId: lead.id,
    channel: "whatsapp-group",
    provider: whatsappNotification.provider,
    status: whatsappNotification.status,
    responseBody:
      "responseBody" in whatsappNotification ? whatsappNotification.responseBody : undefined,
    errorMessage:
      whatsappNotification.status === "failed"
        ? whatsappNotification.errorMessage
        : whatsappNotification.status === "skipped"
          ? whatsappNotification.reason
          : undefined,
  });

  await insertLeadNotificationLog({
    leadId: lead.id,
    channel: "email-internal",
    provider: emailNotification.provider,
    status: emailNotification.status,
    responseBody: "responseBody" in emailNotification ? emailNotification.responseBody : undefined,
    errorMessage:
      emailNotification.status === "failed"
        ? emailNotification.errorMessage
        : emailNotification.status === "skipped"
          ? emailNotification.reason
          : undefined,
  });

  await insertLeadNotificationLog({
    leadId: lead.id,
    channel: "email-autoreply",
    provider: autoReplyNotification.provider,
    status: autoReplyNotification.status,
    responseBody:
      "responseBody" in autoReplyNotification ? autoReplyNotification.responseBody : undefined,
    errorMessage:
      autoReplyNotification.status === "failed"
        ? autoReplyNotification.errorMessage
        : autoReplyNotification.status === "skipped"
          ? autoReplyNotification.reason
          : undefined,
  });

  return {
    lead,
    notificationStatus: whatsappNotification.status,
    emailNotificationStatus: emailNotification.status,
    autoReplyStatus: autoReplyNotification.status,
  };
}
