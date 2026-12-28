import type { WAMessage, WAMessageKey, WAMessageUpdate } from "@whiskeysockets/baileys";
import { randomUUID } from "node:crypto";
import { pool } from "../../db/pool.js";
import {
  whatsappChatEvents,
} from "../../integrations/whatsapp.js";
import {
  downloadConfiguredWhatsappMedia,
  markConfiguredWhatsappMessagesRead,
  sendConfiguredWhatsappChatMedia,
  sendConfiguredWhatsappChatMessage,
} from "../../integrations/whatsapp-cloud-api.js";

type ChatStatus = "sending" | "sent" | "delivered" | "read" | "failed" | "received";
type ChatRow = Record<string, unknown>;

function timestamp(value: unknown) {
  if (typeof value === "number") return new Date(value * 1000);
  if (value && typeof value === "object" && "toNumber" in value && typeof value.toNumber === "function") {
    return new Date(value.toNumber() * 1000);
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? new Date(parsed * 1000) : new Date();
}

function plainText(message: WAMessage) {
  const content = message.message as Record<string, any> | null | undefined;
  if (!content) return "";
  const body = content.ephemeralMessage?.message ?? content.viewOnceMessage?.message ?? content;
  const text = body.conversation ?? body.extendedTextMessage?.text ?? body.imageMessage?.caption ?? body.videoMessage?.caption ?? body.documentMessage?.caption;
  if (text) return String(text).trim();
  if (body.imageMessage) return "[Imagem]";
  if (body.videoMessage) return "[Vídeo]";
  if (body.audioMessage) return "[Áudio]";
  if (body.documentMessage) return "[Documento]";
  if (body.stickerMessage) return "[Figurinha]";
  return "";
}

function directRemoteJid(message: WAMessage) {
  const jid = message.key.remoteJidAlt || message.key.remoteJid || "";
  if (!jid || jid.endsWith("@g.us") || jid.endsWith("@broadcast") || jid === "status@broadcast") return "";
  if (!jid.endsWith("@s.whatsapp.net") && !jid.endsWith("@lid")) return "";
  return jid;
}

export async function findLeadIdByWhatsappJid(remoteJid: string) {
  const digits = remoteJid.split("@")[0].replace(/\D/g, "");
  if (!digits || remoteJid.endsWith("@lid")) return null;
  const result = await pool.query<{ id: string }>(
    `SELECT id FROM leads
     WHERE RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '[^0-9]', '', 'g'), CASE WHEN LENGTH($1) > 12 THEN 11 ELSE 10 END) = RIGHT($1, CASE WHEN LENGTH($1) > 12 THEN 11 ELSE 10 END)
        OR RIGHT(REGEXP_REPLACE(COALESCE(telephone, ''), '[^0-9]', '', 'g'), CASE WHEN LENGTH($1) > 12 THEN 11 ELSE 10 END) = RIGHT($1, CASE WHEN LENGTH($1) > 12 THEN 11 ELSE 10 END)
     ORDER BY created_at DESC LIMIT 1`,
    [digits],
  );
  return result.rows[0]?.id ?? null;
}

function mapMessage(row: ChatRow) {
  return {
    id: row.id,
    remoteJid: row.remote_jid,
    content: row.content,
    direction: row.direction,
    status: row.status,
    errorMessage: row.error_message,
    ownerName: row.owner_name,
    createdAt: (row.message_at as Date).toISOString(),
    mediaType: row.media_type || null,
    mediaMimeType: row.media_mime_type || null,
    mediaFilename: row.media_filename || null,
    hasMedia: Boolean(row.media_id),
  };
}

async function persistBaileysMessage(message: WAMessage, receivedLive: boolean) {
  const remoteJid = directRemoteJid(message);
  const providerMessageId = message.key.id;
  const content = plainText(message);
  if (!remoteJid || !providerMessageId || !content) return;
  const direction = message.key.fromMe ? "outbound" : "inbound";
  const messageAt = timestamp(message.messageTimestamp);
  const leadId = await findLeadIdByWhatsappJid(remoteJid);

  if (direction === "outbound") {
    const adopted = await pool.query(
      `UPDATE crm_whatsapp_messages SET provider_message_id=$1, status=CASE WHEN status IN ('delivered','read') THEN status ELSE 'sent' END, message_at=$2
       WHERE id=(SELECT id FROM crm_whatsapp_messages
         WHERE remote_jid=$3 AND direction='outbound' AND status='sending'
           AND provider_message_id IS NULL AND content=$4
           AND created_at > NOW() - INTERVAL '2 minutes'
         ORDER BY created_at DESC LIMIT 1)
       RETURNING id`,
      [providerMessageId, messageAt, remoteJid, content],
    );
    if (adopted.rowCount) return;
  }

  const inserted = await pool.query(
    `INSERT INTO crm_whatsapp_messages
      (remote_jid, provider_message_id, lead_id, contact_name, direction, content, status, owner_name, message_at, read_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT DO NOTHING`,
    [remoteJid, providerMessageId, leadId, message.key.fromMe ? null : message.pushName || null, direction, content, direction === "inbound" ? "received" : "sent", message.key.fromMe ? "WhatsApp" : null, messageAt, direction === "inbound" && !receivedLive ? messageAt : null],
  );
  if (inserted.rowCount && leadId && direction === "inbound") {
    await pool.query(
      `INSERT INTO crm_interactions (lead_id,type,summary,content,owner_name)
       VALUES ($1,'whatsapp_received','WhatsApp recebido',$2,'WhatsApp')`,
      [leadId, content],
    );
    await pool.query(`UPDATE leads SET last_interaction_at=NOW() WHERE id=$1`, [leadId]);
  }
}

async function persistMessageUpdates(updates: WAMessageUpdate[]) {
  for (const item of updates) {
    const id = item.key.id;
    const remoteJid = item.key.remoteJidAlt || item.key.remoteJid;
    const status = item.update.status;
    if (!id || !remoteJid || status == null) continue;
    const normalized: ChatStatus | null = status >= 4 ? "read" : status === 3 ? "delivered" : status === 2 ? "sent" : status === 0 ? "failed" : null;
    if (!normalized) continue;
    await pool.query(
      `UPDATE crm_whatsapp_messages SET status=$1,error_message=CASE WHEN $1='failed' THEN COALESCE(error_message,'Falha reportada pelo WhatsApp') ELSE error_message END
       WHERE provider_message_id=$2 AND remote_jid IN ($3,$4) AND direction='outbound'`,
      [normalized, id, remoteJid, item.key.remoteJid || remoteJid],
    );
  }
}

whatsappChatEvents.on("messages.upsert", (event: { messages: WAMessage[]; type: string }) => {
  for (const message of event.messages) {
    void persistBaileysMessage(message, event.type === "notify").catch((error) => console.error("Could not persist WhatsApp chat message", error));
  }
});
whatsappChatEvents.on("messaging-history.set", (event: { messages: WAMessage[] }) => {
  for (const message of event.messages) {
    void persistBaileysMessage(message, false).catch((error) => console.error("Could not persist WhatsApp history", error));
  }
});
whatsappChatEvents.on("messages.update", (updates: WAMessageUpdate[]) => {
  void persistMessageUpdates(updates).catch((error) => console.error("Could not update WhatsApp chat status", error));
});

export async function listWhatsappConversations() {
  const { rows } = await pool.query(
    `WITH ranked AS (
       SELECT m.*,
         ROW_NUMBER() OVER (PARTITION BY remote_jid ORDER BY message_at DESC, created_at DESC) AS position,
         COUNT(*) FILTER (WHERE direction='inbound' AND read_at IS NULL) OVER (PARTITION BY remote_jid) AS unread_count,
         FIRST_VALUE(contact_name) OVER (PARTITION BY remote_jid ORDER BY CASE WHEN contact_name IS NULL THEN 1 ELSE 0 END, message_at DESC) AS last_contact_name
       FROM crm_whatsapp_messages m
     )
     SELECT r.remote_jid,r.content,r.direction,r.status,r.message_at,r.unread_count,r.last_contact_name,
       lead.id AS lead_id,lead.full_name,lead.company_name,lead.pipeline_stage,lead.temperature
     FROM ranked r
     LEFT JOIN LATERAL (
       SELECT l.id,l.full_name,l.company_name,l.pipeline_stage,l.temperature FROM leads l
       WHERE l.id=r.lead_id OR (r.remote_jid LIKE '%@s.whatsapp.net' AND (
         RIGHT(REGEXP_REPLACE(COALESCE(l.phone,''), '[^0-9]', '', 'g'), CASE WHEN LENGTH(REGEXP_REPLACE(SPLIT_PART(r.remote_jid,'@',1), '[^0-9]', '', 'g')) > 12 THEN 11 ELSE 10 END)=RIGHT(REGEXP_REPLACE(SPLIT_PART(r.remote_jid,'@',1), '[^0-9]', '', 'g'), CASE WHEN LENGTH(REGEXP_REPLACE(SPLIT_PART(r.remote_jid,'@',1), '[^0-9]', '', 'g')) > 12 THEN 11 ELSE 10 END)
         OR RIGHT(REGEXP_REPLACE(COALESCE(l.telephone,''), '[^0-9]', '', 'g'), CASE WHEN LENGTH(REGEXP_REPLACE(SPLIT_PART(r.remote_jid,'@',1), '[^0-9]', '', 'g')) > 12 THEN 11 ELSE 10 END)=RIGHT(REGEXP_REPLACE(SPLIT_PART(r.remote_jid,'@',1), '[^0-9]', '', 'g'), CASE WHEN LENGTH(REGEXP_REPLACE(SPLIT_PART(r.remote_jid,'@',1), '[^0-9]', '', 'g')) > 12 THEN 11 ELSE 10 END)
       )) ORDER BY (l.id=r.lead_id) DESC,l.created_at DESC LIMIT 1
     ) lead ON TRUE
     WHERE r.position=1
     ORDER BY r.message_at DESC LIMIT 500`,
  );
  return rows.map((row) => ({
    remoteJid: row.remote_jid,
    phone: String(row.remote_jid).split("@")[0],
    name: row.full_name ?? row.last_contact_name ?? String(row.remote_jid).split("@")[0],
    lead: row.lead_id ? {
      id: row.lead_id,
      fullName: row.full_name,
      companyName: row.company_name,
      pipelineStage: row.pipeline_stage,
      temperature: row.temperature,
    } : null,
    lastMessage: { content: row.content, direction: row.direction, status: row.status, createdAt: (row.message_at as Date).toISOString() },
    unreadCount: Number(row.unread_count),
  }));
}

export async function listWhatsappMessages(remoteJid: string) {
  const { rows } = await pool.query(
    `SELECT id,remote_jid,content,direction,status,error_message,owner_name,message_at,media_id,media_type,media_mime_type,media_filename
     FROM (SELECT id,remote_jid,content,direction,status,error_message,owner_name,message_at,media_id,media_type,media_mime_type,media_filename
           FROM crm_whatsapp_messages WHERE remote_jid=$1 ORDER BY message_at DESC LIMIT 300) recent
     ORDER BY message_at ASC`,
    [remoteJid],
  );
  return rows.map(mapMessage);
}

export async function getWhatsappMedia(remoteJid: string, messageId: string) {
  const result = await pool.query<{ media_id: string | null }>(
    `SELECT media_id FROM crm_whatsapp_messages WHERE remote_jid=$1 AND id=$2`,
    [remoteJid, messageId],
  );
  const mediaId = result.rows[0]?.media_id;
  if (!mediaId) return null;
  return downloadConfiguredWhatsappMedia(mediaId);
}

export async function markWhatsappConversationRead(remoteJid: string) {
  const result = await pool.query<{ provider_message_id: string }>(
    `UPDATE crm_whatsapp_messages SET read_at=NOW()
     WHERE remote_jid=$1 AND direction='inbound' AND read_at IS NULL
     RETURNING provider_message_id`,
    [remoteJid],
  );
  const keys: WAMessageKey[] = result.rows.flatMap((row) => row.provider_message_id && !row.provider_message_id.startsWith("legacy:") ? [{ remoteJid, id: row.provider_message_id, fromMe: false }] : []);
  await markConfiguredWhatsappMessagesRead(keys);
}

export async function sendWhatsappConversationMessage(remoteJid: string, content: string, ownerName: string) {
  if (remoteJid.endsWith("@g.us") || remoteJid.endsWith("@broadcast") || !(/@s\.whatsapp\.net$/.test(remoteJid) || /@lid$/.test(remoteJid))) {
    throw new Error("Conversa individual de WhatsApp inválida.");
  }
  const id = randomUUID();
  const leadId = await findLeadIdByWhatsappJid(remoteJid);
  const created = await pool.query(
    `INSERT INTO crm_whatsapp_messages (id,remote_jid,lead_id,direction,content,status,owner_name)
     VALUES ($1,$2,$3,'outbound',$4,'sending',$5)
     RETURNING id,remote_jid,content,direction,status,error_message,owner_name,message_at`,
    [id, remoteJid, leadId, content, ownerName],
  );
  const result = await sendConfiguredWhatsappChatMessage(remoteJid, content);
  const sent = result.status === "sent";
  const responseBody = result.status === "sent" ? result.responseBody as { key?: { id?: string }; messages?: Array<{ id?: string }>; messageTimestamp?: unknown } : null;
  const providerMessageId = responseBody?.key?.id ?? responseBody?.messages?.[0]?.id ?? null;
  const messageAt = responseBody?.messageTimestamp ? timestamp(responseBody.messageTimestamp) : new Date();
  const errorMessage = result.status === "failed" ? result.errorMessage : result.status === "skipped" ? result.reason : null;
  const updated = await pool.query(
    `UPDATE crm_whatsapp_messages SET provider_message_id=$1,status=CASE WHEN status IN ('delivered','read') THEN status ELSE $2 END,error_message=$3,message_at=$4
     WHERE id=$5 RETURNING id,remote_jid,content,direction,status,error_message,owner_name,message_at`,
    [providerMessageId, sent ? "sent" : "failed", errorMessage, messageAt, id],
  );
  if (leadId) {
    await pool.query(
      `INSERT INTO crm_interactions (lead_id,type,summary,content,owner_name)
       VALUES ($1,'whatsapp_sent',$2,$3,$4)`,
      [leadId, sent ? "WhatsApp enviado" : "Falha ao enviar WhatsApp", content, ownerName],
    );
    await pool.query(`UPDATE leads SET last_interaction_at=NOW() WHERE id=$1`, [leadId]);
  }
  return mapMessage(updated.rows[0] ?? created.rows[0]);
}

export async function sendWhatsappConversationMedia(
  remoteJid: string,
  file: Buffer,
  mimeType: string,
  fileName: string,
  kind: "image" | "video" | "audio" | "document",
  ownerName: string,
) {
  if (remoteJid.endsWith("@g.us") || remoteJid.endsWith("@broadcast") || !/^\d{8,20}@s\.whatsapp\.net$/.test(remoteJid)) {
    throw new Error("Conversa individual de WhatsApp inválida.");
  }
  const id = randomUUID();
  const leadId = await findLeadIdByWhatsappJid(remoteJid);
  const content = `[${kind === "document" ? "Documento" : kind === "audio" ? "Áudio" : kind === "video" ? "Vídeo" : "Imagem"}${fileName ? `: ${fileName}` : ""}]`;
  const created = await pool.query(
    `INSERT INTO crm_whatsapp_messages (id,remote_jid,lead_id,direction,content,status,owner_name,media_type,media_mime_type,media_filename)
     VALUES ($1,$2,$3,'outbound',$4,'sending',$5,$6,$7,$8)
     RETURNING id,remote_jid,content,direction,status,error_message,owner_name,message_at,media_id,media_type,media_mime_type,media_filename`,
    [id, remoteJid, leadId, content, ownerName, kind, mimeType, fileName],
  );
  const result = await sendConfiguredWhatsappChatMedia(remoteJid, file, mimeType, fileName, kind);
  const sent = result.status === "sent";
  const body = sent ? result.responseBody as { messages?: Array<{ id?: string }>; mediaId?: string } : null;
  const providerMessageId = body?.messages?.[0]?.id ?? null;
  const errorMessage = result.status === "failed" ? result.errorMessage : result.status === "skipped" ? result.reason : null;
  const updated = await pool.query(
    `UPDATE crm_whatsapp_messages SET provider_message_id=$1,media_id=$2,status=$3,error_message=$4,message_at=NOW()
     WHERE id=$5 RETURNING id,remote_jid,content,direction,status,error_message,owner_name,message_at,media_id,media_type,media_mime_type,media_filename`,
    [providerMessageId, body?.mediaId ?? null, sent ? "sent" : "failed", errorMessage, id],
  );
  if (leadId) {
    await pool.query(`INSERT INTO crm_interactions (lead_id,type,summary,content,owner_name) VALUES ($1,$2,$3,$4,$5)`, [leadId, sent ? "whatsapp_sent" : "whatsapp_sent", sent ? "Mídia enviada pelo WhatsApp" : "Falha ao enviar mídia pelo WhatsApp", content, ownerName]);
    await pool.query(`UPDATE leads SET last_interaction_at=NOW() WHERE id=$1`, [leadId]);
  }
  return mapMessage(updated.rows[0] ?? created.rows[0]);
}
