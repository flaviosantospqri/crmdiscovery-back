import { pool } from "../../db/pool.js";
import { findLeadIdByWhatsappJid } from "./whatsapp-chat.service.js";

type MetaWebhookMessage = {
  from?: string;
  id?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  image?: { caption?: string };
  video?: { caption?: string };
  document?: { filename?: string; caption?: string };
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

function contactNameFor(value: MetaWebhookValue, waId: string) {
  return value.contacts?.find((contact) => contact.wa_id === waId)?.profile?.name ?? null;
}

async function persistInboundMessage(value: MetaWebhookValue, message: MetaWebhookMessage) {
  const waId = message.from?.replace(/\D/g, "");
  const providerMessageId = message.id;
  const content = messageContent(message);
  if (!waId || !providerMessageId || !content) return;

  const remoteJid = `${waId}@s.whatsapp.net`;
  const leadId = await findLeadIdByWhatsappJid(remoteJid);
  const contactName = contactNameFor(value, waId);
  const messageAt = timestamp(message.timestamp);
  const inserted = await pool.query(
    `INSERT INTO crm_whatsapp_messages
      (remote_jid, provider_message_id, lead_id, contact_name, direction, content, status, message_at)
     VALUES ($1,$2,$3,$4,'inbound',$5,'received',$6)
     ON CONFLICT DO NOTHING
     RETURNING id`,
    [remoteJid, providerMessageId, leadId, contactName, content, messageAt],
  );

  if (!inserted.rowCount || !leadId) return;
  await pool.query(
    `INSERT INTO crm_interactions (lead_id,type,summary,content,owner_name)
     VALUES ($1,'whatsapp_received','WhatsApp recebido',$2,'WhatsApp')`,
    [leadId, content],
  );
  await pool.query(`UPDATE leads SET last_interaction_at=NOW() WHERE id=$1`, [leadId]);
}

async function persistMessageStatus(status: MetaWebhookStatus) {
  const providerMessageId = status.id;
  const recipient = status.recipient_id?.replace(/\D/g, "");
  if (!providerMessageId || !recipient) return;

  const normalizedStatus = status.status;
  if (!normalizedStatus || !["sent", "delivered", "read", "failed"].includes(normalizedStatus)) return;

  const error = status.errors?.[0];
  const errorMessage = error?.error_data?.details ?? error?.message ?? error?.title ?? null;
  await pool.query(
    `UPDATE crm_whatsapp_messages
     SET status=$1,error_message=CASE WHEN $1='failed' THEN $2 ELSE error_message END,
         message_at=COALESCE($3,message_at)
     WHERE provider_message_id=$4 AND remote_jid=$5 AND direction='outbound'`,
    [normalizedStatus, errorMessage, status.timestamp ? timestamp(status.timestamp) : null, providerMessageId, `${recipient}@s.whatsapp.net`],
  );
}

export async function processMetaWhatsappWebhook(payload: MetaWebhookPayload) {
  if (payload.object !== "whatsapp_business_account" || !Array.isArray(payload.entry)) {
    throw new Error("Unsupported Meta WhatsApp webhook payload");
  }

  for (const entry of payload.entry) {
    for (const change of entry.changes ?? []) {
      if (change.field !== "messages" || !change.value) continue;
      const value = change.value;
      for (const message of value.messages ?? []) await persistInboundMessage(value, message);
      for (const status of value.statuses ?? []) await persistMessageStatus(status);
    }
  }
}
