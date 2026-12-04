import { env } from "../config/env.js";
import {
  getWhatsappStatus as getBaileysWhatsappStatus,
  markWhatsappMessagesRead as markBaileysMessagesRead,
  sendWhatsappChatMessage as sendBaileysChatMessage,
  sendWhatsappMessage as sendBaileysMessage,
  type NotificationResult,
} from "./whatsapp.js";
import type { WAMessageKey } from "@whiskeysockets/baileys";

const META_PROVIDER = "meta-whatsapp-cloud-api";

type GraphMessageResponse = {
  messages?: Array<{ id?: string }>;
  error?: {
    message?: string;
    error_user_title?: string;
    error_data?: { details?: string };
    code?: number;
  };
};

function metaConfigured() {
  return Boolean(env.META_ACCESS_TOKEN && env.META_PHONE_NUMBER_ID);
}

function metaErrorText(body: GraphMessageResponse) {
  const error = body.error;
  const summary = error?.error_user_title || error?.error_data?.details || error?.message;
  return error?.code ? `Meta ${error.code}: ${summary || "falha ao enviar mensagem"}` : summary || "A Meta não confirmou o envio da mensagem.";
}

function normalizeRecipient(value: string) {
  const digits = value.split("@")[0].replace(/\D/g, "");
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

async function sendMetaTextMessage(recipient: string, message: string): Promise<NotificationResult> {
  if (!env.WHATSAPP_NOTIFICATIONS_ENABLED) {
    return { provider: META_PROVIDER, status: "skipped", reason: "O envio do WhatsApp está desativado" };
  }
  if (!metaConfigured()) {
    return { provider: META_PROVIDER, status: "failed", errorMessage: "Configure META_ACCESS_TOKEN e META_PHONE_NUMBER_ID no Render." };
  }

  const to = normalizeRecipient(recipient);
  if (!/^\d{8,20}$/.test(to)) {
    return { provider: META_PROVIDER, status: "failed", errorMessage: "O destinatário não tem um número de WhatsApp válido." };
  }

  try {
    const response = await fetch(`https://graph.facebook.com/${env.META_GRAPH_API_VERSION}/${env.META_PHONE_NUMBER_ID}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.META_ACCESS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "text",
        text: { preview_url: false, body: message },
      }),
    });
    const body = await response.json() as GraphMessageResponse;
    const messageId = body.messages?.[0]?.id;
    if (!response.ok || !messageId) {
      return { provider: META_PROVIDER, status: "failed", errorMessage: metaErrorText(body), responseBody: body };
    }
    return { provider: META_PROVIDER, status: "sent", responseBody: { messages: [{ id: messageId }] } };
  } catch (error) {
    return {
      provider: META_PROVIDER,
      status: "failed",
      errorMessage: error instanceof Error ? error.message : "Não foi possível conectar à API da Meta.",
    };
  }
}

export function getConfiguredWhatsappStatus() {
  if (env.WHATSAPP_PROVIDER !== "meta") return getBaileysWhatsappStatus();
  const configured = metaConfigured();
  return {
    enabled: env.WHATSAPP_NOTIFICATIONS_ENABLED,
    provider: META_PROVIDER,
    state: env.WHATSAPP_NOTIFICATIONS_ENABLED && configured ? "open" : "closed",
    lastError: !env.WHATSAPP_NOTIFICATIONS_ENABLED
      ? "O envio do WhatsApp está desativado"
      : configured ? null : "Configure META_ACCESS_TOKEN e META_PHONE_NUMBER_ID no Render.",
    hasPendingQrCode: false,
    targetGroup: null,
  };
}

export async function sendConfiguredWhatsappMessage(phone: string, message: string) {
  return env.WHATSAPP_PROVIDER === "meta"
    ? sendMetaTextMessage(phone, message)
    : sendBaileysMessage(phone, message);
}

export async function sendConfiguredWhatsappChatMessage(remoteJid: string, message: string) {
  if (env.WHATSAPP_PROVIDER === "meta") {
    if (remoteJid.endsWith("@lid")) {
      return { provider: META_PROVIDER, status: "failed", errorMessage: "A Cloud API precisa do número de telefone do contato; esta conversa só tem um identificador privado." } satisfies NotificationResult;
    }
    return sendMetaTextMessage(remoteJid, message);
  }
  return sendBaileysChatMessage(remoteJid, message);
}

export async function markConfiguredWhatsappMessagesRead(keys: WAMessageKey[]) {
  if (env.WHATSAPP_PROVIDER !== "meta") {
    await markBaileysMessagesRead(keys);
    return;
  }
  if (!metaConfigured() || !env.WHATSAPP_NOTIFICATIONS_ENABLED) return;

  const messageIds = [...new Set(keys.flatMap((key) => key.id ? [key.id] : []))];
  for (const messageId of messageIds) {
    try {
      const response = await fetch(`https://graph.facebook.com/${env.META_GRAPH_API_VERSION}/${env.META_PHONE_NUMBER_ID}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.META_ACCESS_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: messageId }),
      });
      if (!response.ok) console.warn("Meta did not accept a WhatsApp read receipt", response.status);
    } catch (error) {
      console.warn("Could not send Meta WhatsApp read receipt", error instanceof Error ? error.message : "unknown error");
    }
  }
}
