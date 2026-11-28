import { Boom } from "@hapi/boom";
import { EventEmitter } from "node:events";
import makeWASocket, {
  Browsers,
  DisconnectReason,
  isJidGroup,
  type ConnectionState,
  type WASocket,
  type WAMessage,
  type WAMessageKey,
  type WAMessageUpdate,
  useMultiFileAuthState,
} from "@whiskeysockets/baileys";
import path from "node:path";
import QRCode from "qrcode";
import { env } from "../config/env.js";
import type { LeadRecord } from "../modules/leads/lead.repository.js";

const WHATSAPP_PROVIDER = "baileys-whatsapp-web";
const SOCKET_CONNECT_TIMEOUT_MS = 15_000;

type WhatsappRuntimeState = "disabled" | "idle" | "connecting" | "open" | "closed";

export type NotificationResult =
  | {
      provider: string;
      status: "sent";
      responseBody: unknown;
    }
  | {
      provider: string;
      status: "skipped";
      reason: string;
    }
  | {
      provider: string;
      status: "failed";
      errorMessage: string;
      responseBody?: unknown;
    };

let socket: WASocket | null = null;
let socketPromise: Promise<WASocket> | null = null;
let runtimeState: WhatsappRuntimeState = env.WHATSAPP_NOTIFICATIONS_ENABLED ? "idle" : "disabled";
let lastConnectionError: string | null = null;
let resolvedGroupJid: string | null = env.WHATSAPP_BAILEYS_GROUP_JID?.trim() || null;
let pairingCodeRequested = false;
let latestQrCodeDataUrl: string | null = null;
export const whatsappChatEvents = new EventEmitter();

function formatLeadMessage(lead: LeadRecord) {
  const priorityText = lead.priorities.length > 0 ? lead.priorities.join(", ") : "Nao informadas";

  return [
    `${env.WHATSAPP_MESSAGE_PREFIX}`,
    `Lead: ${lead.fullName}`,
    `Empresa: ${lead.companyName}`,
    `Email: ${lead.email}`,
    `Telefone: ${lead.phone || "Nao informado"}`,
    `Tipo de conversao: ${lead.conversionType}`,
    `Modalidade: ${lead.serviceType}`,
    `Fase: ${lead.projectStage}`,
    `Prazo: ${lead.desiredTimeline}`,
    `Orcamento: ${lead.budgetRange}`,
    `Prioridades: ${priorityText}`,
    `Projeto: ${lead.projectName || "Nao informado"}`,
  ].join("\n");
}

function normalizeComparisonValue(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .toLocaleLowerCase("pt-BR");
}

function describeConnectionError(error: unknown) {
  if (error instanceof Error) {
    return error.message;
  }

  return "Unknown WhatsApp connection error";
}

function getDisconnectStatusCode(error: unknown) {
  if (error instanceof Boom) {
    return error.output?.statusCode;
  }

  return undefined;
}

async function maybeRequestPairingCode(sock: WASocket) {
  if (!env.WHATSAPP_BAILEYS_USE_PAIRING_CODE || pairingCodeRequested || sock.authState.creds.registered) {
    return;
  }

  if (!env.WHATSAPP_BAILEYS_PAIRING_PHONE_NUMBER) {
    console.warn(
      "WhatsApp pairing code mode is enabled, but WHATSAPP_BAILEYS_PAIRING_PHONE_NUMBER is missing.",
    );
    return;
  }

  pairingCodeRequested = true;

  try {
    const code = await sock.requestPairingCode(env.WHATSAPP_BAILEYS_PAIRING_PHONE_NUMBER);
    console.log(`WhatsApp pairing code: ${code}`);
  } catch (error) {
    pairingCodeRequested = false;
    lastConnectionError = describeConnectionError(error);
    console.error("Failed to request WhatsApp pairing code", error);
  }
}

function scheduleReconnect() {
  if (!env.WHATSAPP_NOTIFICATIONS_ENABLED || socketPromise) {
    return;
  }

  setTimeout(() => {
    void ensureSocket().catch((error) => {
      lastConnectionError = describeConnectionError(error);
      console.error("Failed to reconnect WhatsApp provider", error);
    });
  }, 3_000);
}

function attachSocketListeners(sock: WASocket, saveCreds: () => Promise<void>) {
  sock.ev.on("creds.update", () => {
    void saveCreds();
  });

  sock.ev.on("messages.upsert", (event: { messages: WAMessage[]; type: string }) => {
    whatsappChatEvents.emit("messages.upsert", event);
  });

  sock.ev.on("messaging-history.set", (event: { messages: WAMessage[] }) => {
    whatsappChatEvents.emit("messaging-history.set", event);
  });

  sock.ev.on("messages.update", (updates: WAMessageUpdate[]) => {
    whatsappChatEvents.emit("messages.update", updates);
  });

  sock.ev.on("connection.update", (update: Partial<ConnectionState>) => {
    if (update.connection === "connecting") {
      runtimeState = "connecting";
      lastConnectionError = null;
    }

    if (update.qr) {
      runtimeState = "connecting";
      void QRCode.toDataURL(update.qr, {
        margin: 1,
        width: 360,
      })
        .then((dataUrl: string) => {
          latestQrCodeDataUrl = dataUrl;
        })
        .catch((error: unknown) => {
          console.error("Failed to generate WhatsApp QR code image", error);
        });
      console.log("WhatsApp QR code updated. Scan the terminal QR to connect the lead notifier.");
    }

    if (update.connection === "open") {
      runtimeState = "open";
      lastConnectionError = null;
      pairingCodeRequested = false;
      latestQrCodeDataUrl = null;
      console.log("WhatsApp lead notifier connected.");
    }

    if (update.connection === "close") {
      const statusCode = getDisconnectStatusCode(update.lastDisconnect?.error);
      const shouldReconnect = statusCode !== DisconnectReason.loggedOut;

      runtimeState = "closed";
      socket = null;
      socketPromise = null;
      pairingCodeRequested = false;
      latestQrCodeDataUrl = null;
      lastConnectionError =
        statusCode === DisconnectReason.loggedOut
          ? "WhatsApp session logged out. Re-authenticate the Baileys session."
          : describeConnectionError(update.lastDisconnect?.error);

      console.warn(
        `WhatsApp connection closed${statusCode ? ` with status ${statusCode}` : ""}. ${
          shouldReconnect ? "Trying to reconnect..." : "Reconnect disabled."
        }`,
      );

      if (shouldReconnect) {
        scheduleReconnect();
      }
    }
  });
}

async function ensureSocket() {
  if (socket) {
    return socket;
  }

  if (socketPromise) {
    return socketPromise;
  }

  runtimeState = "connecting";
  lastConnectionError = null;

  socketPromise = (async () => {
    const authDir = path.resolve(process.cwd(), env.WHATSAPP_BAILEYS_AUTH_DIR);
    const { state, saveCreds } = await useMultiFileAuthState(authDir);

    const sock = makeWASocket({
      auth: state,
      browser: Browsers.windows("Fllatech Lead Bot"),
      markOnlineOnConnect: false,
      printQRInTerminal: !env.WHATSAPP_BAILEYS_USE_PAIRING_CODE,
    });

    socket = sock;
    attachSocketListeners(sock, saveCreds);
    void maybeRequestPairingCode(sock);

    return sock;
  })().catch((error) => {
    runtimeState = "idle";
    socket = null;
    socketPromise = null;
    lastConnectionError = describeConnectionError(error);
    throw error;
  });

  return socketPromise;
}

async function waitForSocketOpen(sock: WASocket, timeoutMs = SOCKET_CONNECT_TIMEOUT_MS) {
  if (runtimeState === "open") {
    return;
  }

  await new Promise<void>((resolve, reject) => {
    const handleUpdate = (update: Partial<ConnectionState>) => {
      if (update.connection === "open") {
        cleanup();
        resolve();
        return;
      }

      if (update.connection === "close") {
        cleanup();
        reject(update.lastDisconnect?.error ?? new Error("WhatsApp connection closed"));
      }
    };

    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for WhatsApp connection"));
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      sock.ev.off("connection.update", handleUpdate);
    };

    sock.ev.on("connection.update", handleUpdate);
  });
}

async function getConnectedSocket() {
  const sock = await ensureSocket();

  if (runtimeState !== "open") {
    await waitForSocketOpen(sock);
  }

  return socket ?? sock;
}

async function resolveTargetGroupJid(sock: WASocket) {
  if (resolvedGroupJid) {
    return resolvedGroupJid;
  }

  const configuredSubject = env.WHATSAPP_BAILEYS_GROUP_SUBJECT?.trim();

  if (!configuredSubject) {
    return null;
  }

  const groups = await sock.groupFetchAllParticipating();
  const targetSubject = normalizeComparisonValue(configuredSubject);
  const match = Object.values(groups).find((group) => {
    return normalizeComparisonValue(group.subject) === targetSubject;
  });

  resolvedGroupJid = match?.id ?? null;
  return resolvedGroupJid;
}

export function initializeWhatsappProvider() {
  if (!env.WHATSAPP_NOTIFICATIONS_ENABLED) {
    return;
  }

  void ensureSocket().catch((error) => {
    lastConnectionError = describeConnectionError(error);
    console.error("Failed to initialize WhatsApp provider", error);
  });
}

export function getWhatsappStatus() {
  return {
    enabled: env.WHATSAPP_NOTIFICATIONS_ENABLED,
    provider: env.WHATSAPP_NOTIFICATIONS_ENABLED ? WHATSAPP_PROVIDER : "disabled",
    state: runtimeState,
    lastError: lastConnectionError,
    hasPendingQrCode: latestQrCodeDataUrl !== null,
    targetGroup: env.WHATSAPP_BAILEYS_GROUP_JID || env.WHATSAPP_BAILEYS_GROUP_SUBJECT || null,
  };
}

export function getWhatsappQrCodeDataUrl() {
  return latestQrCodeDataUrl;
}

export async function notifyWhatsappGroup(lead: LeadRecord): Promise<NotificationResult> {
  if (!env.WHATSAPP_NOTIFICATIONS_ENABLED) {
    return {
      provider: WHATSAPP_PROVIDER,
      status: "skipped",
      reason: "WhatsApp notifications are disabled",
    };
  }

  if (!env.WHATSAPP_BAILEYS_GROUP_JID && !env.WHATSAPP_BAILEYS_GROUP_SUBJECT) {
    return {
      provider: WHATSAPP_PROVIDER,
      status: "skipped",
      reason: "Configure WHATSAPP_BAILEYS_GROUP_JID or WHATSAPP_BAILEYS_GROUP_SUBJECT",
    };
  }

  try {
    const sock = await getConnectedSocket();
    const groupJid = await resolveTargetGroupJid(sock);

    if (!groupJid) {
      return {
        provider: WHATSAPP_PROVIDER,
        status: "skipped",
        reason: "WhatsApp group could not be resolved from the current session",
      };
    }

    if (!isJidGroup(groupJid)) {
      return {
        provider: WHATSAPP_PROVIDER,
        status: "failed",
        errorMessage: "Configured WhatsApp destination is not a group JID",
      };
    }

    const response = await sock.sendMessage(groupJid, {
      text: formatLeadMessage(lead),
    });

    return {
      provider: WHATSAPP_PROVIDER,
      status: "sent",
      responseBody: response
        ? {
            key: response.key,
            messageTimestamp: response.messageTimestamp,
          }
        : {
            delivered: true,
          },
    };
  } catch (error) {
    const errorMessage = describeConnectionError(error);
    const isConnectionIssue =
      errorMessage.includes("Timed out waiting for WhatsApp connection") ||
      errorMessage.includes("Connection Closed") ||
      errorMessage.includes("QR refs attempts ended");

    if (isConnectionIssue) {
      return {
        provider: WHATSAPP_PROVIDER,
        status: "skipped",
        reason: "WhatsApp is not connected yet. Authenticate the Baileys session first.",
      };
    }

    return {
      provider: WHATSAPP_PROVIDER,
      status: "failed",
      errorMessage,
    };
  }
}

/** Sends through the same Baileys socket used by lead notifications. */
export async function sendWhatsappMessage(phone: string, text: string): Promise<NotificationResult> {
  if (!env.WHATSAPP_NOTIFICATIONS_ENABLED) {
    return { provider: WHATSAPP_PROVIDER, status: "skipped", reason: "WhatsApp notifications are disabled" };
  }

  const digits = phone.replace(/\D/g, "");
  const brazilianNumber = digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
  if (brazilianNumber.length < 12) {
    return { provider: WHATSAPP_PROVIDER, status: "failed", errorMessage: "A valid WhatsApp number is required" };
  }

  try {
    const sock = await getConnectedSocket();
    const jid = `${brazilianNumber}@s.whatsapp.net`;
    const registered = await sock.onWhatsApp(jid);
    if (!registered?.[0]?.exists) {
      return { provider: WHATSAPP_PROVIDER, status: "failed", errorMessage: "Este número não está disponível no WhatsApp" };
    }
    const response = await sock.sendMessage(jid, { text });
    return {
      provider: WHATSAPP_PROVIDER,
      status: "sent",
      responseBody: { key: response?.key, messageTimestamp: response?.messageTimestamp },
    };
  } catch (error) {
    return { provider: WHATSAPP_PROVIDER, status: "failed", errorMessage: describeConnectionError(error) };
  }
}

/** Sends one chat message through the existing Baileys session. */
export async function sendWhatsappChatMessage(remoteJid: string, text: string): Promise<NotificationResult> {
  if (!env.WHATSAPP_NOTIFICATIONS_ENABLED) {
    return { provider: WHATSAPP_PROVIDER, status: "skipped", reason: "WhatsApp notifications are disabled" };
  }

  const jid = remoteJid.includes("@")
    ? remoteJid
    : `${remoteJid.replace(/\D/g, "")}@s.whatsapp.net`;
  if (!/^(\d{8,20}@s\.whatsapp\.net|[a-zA-Z0-9._-]{4,80}@lid)$/.test(jid)) {
    return { provider: WHATSAPP_PROVIDER, status: "failed", errorMessage: "Um número válido de WhatsApp é necessário" };
  }

  try {
    const sock = await getConnectedSocket();
    if (jid.endsWith("@s.whatsapp.net")) {
      const registered = await sock.onWhatsApp(jid);
      if (!registered?.[0]?.exists) {
        return { provider: WHATSAPP_PROVIDER, status: "failed", errorMessage: "Este número não está disponível no WhatsApp" };
      }
    }
    const response = await sock.sendMessage(jid, { text });
    return {
      provider: WHATSAPP_PROVIDER,
      status: "sent",
      responseBody: { key: response?.key, messageTimestamp: response?.messageTimestamp },
    };
  } catch (error) {
    return { provider: WHATSAPP_PROVIDER, status: "failed", errorMessage: describeConnectionError(error) };
  }
}

/** Marks messages as read on the user's connected WhatsApp device when available. */
export async function markWhatsappMessagesRead(keys: WAMessageKey[]) {
  if (!socket || runtimeState !== "open" || keys.length === 0) return;
  try {
    await socket.readMessages(keys);
  } catch (error) {
    console.warn("Could not send WhatsApp read receipt", describeConnectionError(error));
  }
}
