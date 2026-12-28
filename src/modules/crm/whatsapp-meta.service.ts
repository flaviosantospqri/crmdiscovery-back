import { pool } from "../../db/pool.js";
import { findLeadIdByWhatsappJid } from "./whatsapp-chat.service.js";

type MetaWebhookMessage = {
  from?: string;
  id?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  image?: { id?: string; mime_type?: string; caption?: string };
  video?: { id?: string; mime_type?: string; caption?: string };
  audio?: { id?: string; mime_type?: string; voice?: boolean };
  document?: { id?: string; mime_type?: string; filename?: string; caption?: string };
  sticker?: { id?: string; mime_type?: string; animated?: boolean };
  interactive?: {
    button_reply?: { title?: string };
    list_reply?: { title?: string };
  };
  button?: { text?: string };
};

type MetaWebhookStatus = {
  id?: string;
  status?: string;
  timestamp?: string;
  recipient_id?: string;
  errors?: Array<{ title?: string; message?: string; error_data?: { details?: string } }>;
};

type MetaWebhookValue = {
  metadata?: { phone_number_id?: string; display_phone_number?: string };
  contacts?: Array<{ wa_id?: string; profile?: { name?: string } }>;
  messages?: MetaWebhookMessage[];
  statuses?: MetaWebhookStatus[];
};

type MetaWebhookPayload = {
  object?: string;
  entry?: Array<{
    changes?: Array<{ field?: string; value?: MetaWebhookValue }>;
  }>;
};

function timestamp(value?: string) {
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000) : new Date();
}

function messageContent(message: MetaWebhookMessage) {
  const type = message.type ?? "unsupported";
  if (type === "text") return message.text?.body?.trim() || "";
  if (type === "interactive") return message.interactive?.button_reply?.title || message.interactive?.list_reply?.title || "[Resposta interativa]";
  if (type === "button") return message.button?.text || "[Resposta de botão]";
  if (type === "image") return message.image?.caption?.trim() || "[Imagem]";
  if (type === "video") return message.video?.caption?.trim() || "[Vídeo]";
  if (type === "document") return message.document?.caption?.trim() || `[Documento${message.document?.filename ? `: ${message.document.filename}` : ""}]`;
  if (type === "audio" || type === "voice") return "[Áudio]";
  if (type === "sticker") return "[Figurinha]";
  if (type === "location") return "[Localização]";
  if (type === "contacts") return "[Contato compartilhado]";
  if (type === "reaction") return "[Reação]";
  return `[Mensagem ${type}]`;
}

function mediaDetails(message: MetaWebhookMessage) {
  const type = message.type;
  if (type === "image" && message.image?.id) return { id: message.image.id, type, mime: message.image.mime_type || "image/jpeg", filename: null };
  if (type === "video" && message.video?.id) return { id: message.video.id, type, mime: message.video.mime_type || "video/mp4", filename: null };
  if ((type === "audio" || type === "voice") && message.audio?.id) return { id: message.audio.id, type: "audio", mime: message.audio.mime_type || "audio/ogg", filename: null };
  if (type === "document" && message.document?.id) return { id: message.document.id, type, mime: message.document.mime_type || "application/octet-stream", filename: message.document.filename || null };
  if (type === "sticker" && message.sticker?.id) return { id: message.sticker.id, type, mime: message.sticker.mime_type || "image/webp", filename: null };
  return null;
}

function contactNameFor(value: MetaWebhookValue, waId: string) {
  return value.contacts?.find((contact) => contact.wa_id === waId)?.profile?.name ?? null;
}

async function persistInboundMessage(value: MetaWebhookValue, message: MetaWebhookMessage) {
  const waId = message.from?.replace(/\D/g, "");
  const providerMessageId = message.id;
  const content = messageContent(message);
  if (!waId || !providerMessageId || !content) return { outcome: "skipped" as const, reason: "missing_required_fields" };

  const remoteJid = `${waId}@s.whatsapp.net`;
  const leadId = await findLeadIdByWhatsappJid(remoteJid);
  const contactName = contactNameFor(value, waId);
  const messageAt = timestamp(message.timestamp);
  const media = mediaDetails(message);
  const inserted = await pool.query(
    `INSERT INTO crm_whatsapp_messages
      (remote_jid, provider_message_id, lead_id, contact_name, direction, content, status, message_at, media_id, media_type, media_mime_type, media_filename)
     VALUES ($1,$2,$3,$4,'inbound',$5,'received',$6,$7,$8,$9,$10)
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [remoteJid, providerMessageId, leadId, contactName, content, messageAt, media?.id || null, media?.type || null, media?.mime || null, media?.filename || null],
  );

  if (!inserted.rowCount) return { outcome: "duplicate" as const, leadLinked: Boolean(leadId) };
  if (!leadId) return { outcome: "inserted" as const, leadLinked: false };
  await pool.query(
    `INSERT INTO crm_interactions (lead_id,type,summary,content,owner_name)
     VALUES ($1,'whatsapp_received','WhatsApp recebido',$2,'WhatsApp')`,
    [leadId, content],
  );
  await pool.query(`UPDATE leads SET last_interaction_at=NOW() WHERE id=$1`, [leadId]);
  return { outcome: "inserted" as const, leadLinked: true };
}

async function persistMessageStatus(status: MetaWebhookStatus) {
  const providerMessageId = status.id;
  const recipient = status.recipient_id?.replace(/\D/g, "");
  if (!providerMessageId || !recipient) return { outcome: "skipped" as const, reason: "missing_required_fields" };

  const normalizedStatus = status.status;
  if (!normalizedStatus || !["sent", "delivered", "read", "failed"].includes(normalizedStatus)) {
    return { outcome: "skipped" as const, reason: "unsupported_status" };
  }

  const error = status.errors?.[0];
  const errorMessage = error?.error_data?.details ?? error?.message ?? error?.title ?? null;
  const result = await pool.query(
    `UPDATE crm_whatsapp_messages
     SET status=$1,error_message=CASE WHEN $1='failed' THEN $2 ELSE error_message END,
         message_at=COALESCE($3,message_at)
     WHERE provider_message_id=$4 AND remote_jid=$5 AND direction='outbound'`,
    [normalizedStatus, errorMessage, status.timestamp ? timestamp(status.timestamp) : null, providerMessageId, `${recipient}@s.whatsapp.net`],
  );
  return result.rowCount ? { outcome: "updated" as const } : { outcome: "unmatched" as const };
}

export async function processMetaWhatsappWebhook(payload: MetaWebhookPayload) {
  if (payload.object !== "whatsapp_business_account" || !Array.isArray(payload.entry)) {
    throw new Error("Unsupported Meta WhatsApp webhook payload");
  }

  const summary = {
    entries: payload.entry.length,
    changes: 0,
    ignoredChanges: 0,
    inboundMessages: 0,
    inboundInserted: 0,
    inboundDuplicates: 0,
    inboundSkipped: 0,
    inboundWithoutLead: 0,
    statusEvents: 0,
    statusesUpdated: 0,
    statusesUnmatched: 0,
    statusesSkipped: 0,
  };

  for (const entry of payload.entry) {
    for (const change of entry.changes ?? []) {
      summary.changes += 1;
      if (change.field !== "messages" || !change.value) {
        summary.ignoredChanges += 1;
        continue;
      }
      const value = change.value;
      for (const message of value.messages ?? []) {
        summary.inboundMessages += 1;
        const result = await persistInboundMessage(value, message);
        if (result.outcome === "inserted") {
          summary.inboundInserted += 1;
          if (!result.leadLinked) summary.inboundWithoutLead += 1;
        } else if (result.outcome === "duplicate") {
          summary.inboundDuplicates += 1;
        } else {
          summary.inboundSkipped += 1;
        }
      }
      for (const status of value.statuses ?? []) {
        summary.statusEvents += 1;
        const result = await persistMessageStatus(status);
        if (result.outcome === "updated") summary.statusesUpdated += 1;
        else if (result.outcome === "unmatched") summary.statusesUnmatched += 1;
        else summary.statusesSkipped += 1;
      }
    }
  }

  return summary;
}
