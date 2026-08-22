import { notifyWhatsappGroup } from "../../integrations/whatsapp.js";
import { insertLead, insertLeadNotificationLog, type LeadRecord } from "./lead.repository.js";
import type { CreateLeadInput } from "./lead.schema.js";

export async function createLead(input: CreateLeadInput): Promise<{
  lead: LeadRecord;
  notificationStatus: "sent" | "skipped" | "failed";
}> {
  const lead = await insertLead(input);
  const notification = await notifyWhatsappGroup(lead);

  await insertLeadNotificationLog({
    leadId: lead.id,
    channel: "whatsapp-group",
    provider: notification.provider,
    status: notification.status,
    responseBody: "responseBody" in notification ? notification.responseBody : undefined,
    errorMessage:
      notification.status === "failed"
        ? notification.errorMessage
        : notification.status === "skipped"
          ? notification.reason
          : undefined,
  });

  return {
    lead,
    notificationStatus: notification.status,
  };
}
