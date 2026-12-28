import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { Router } from "express";
import { env } from "../config/env.js";
import { processMetaWhatsappWebhook } from "../modules/crm/whatsapp-meta.service.js";

export const whatsappMetaWebhookRouter = Router();

function queryValue(value: unknown) {
  return typeof value === "string" ? value : "";
}

function logWebhook(event: string, details: Record<string, unknown>) {
  console.info(JSON.stringify({ scope: "meta_whatsapp_webhook", event, ...details }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function summarizePayload(payload: unknown) {
  if (!isRecord(payload)) return { payloadObject: null, entries: 0, changes: 0, fields: [], phoneNumberIds: [], inboundMessages: 0, messageTypes: [], statusEvents: 0 };
  const entries = Array.isArray(payload.entry) ? payload.entry : [];
  const changes = entries.flatMap((entry) => isRecord(entry) && Array.isArray(entry.changes) ? entry.changes : []);
  const values = changes.map((change) => isRecord(change) && isRecord(change.value) ? change.value : {});
  const messages = values.flatMap((value) => Array.isArray(value.messages) ? value.messages : []);
  const statuses = values.flatMap((value) => Array.isArray(value.statuses) ? value.statuses : []);

  return {
    payloadObject: typeof payload.object === "string" ? payload.object : null,
    entries: entries.length,
    changes: changes.length,
    fields: [...new Set(changes.flatMap((change) => isRecord(change) && typeof change.field === "string" ? [change.field] : []))],
    // This is a Meta asset ID, not a secret or a customer's phone number.
    phoneNumberIds: [...new Set(values.flatMap((value) => isRecord(value.metadata) && typeof value.metadata.phone_number_id === "string" ? [value.metadata.phone_number_id] : []))],
    inboundMessages: messages.length,
    messageTypes: [...new Set(messages.flatMap((message) => isRecord(message) && typeof message.type === "string" ? [message.type] : []))],
    statusEvents: statuses.length,
    statuses: [...new Set(statuses.flatMap((status) => isRecord(status) && typeof status.status === "string" ? [status.status] : []))],
  };
}

whatsappMetaWebhookRouter.get("/", (request, response) => {
  const requestId = randomUUID();
  const verifyToken = env.META_WEBHOOK_VERIFY_TOKEN;
  if (!verifyToken) {
    logWebhook("verification_unconfigured", { requestId, method: request.method, httpStatus: 503 });
    response.status(503).send("Meta webhook verification is not configured");
    return;
  }

  const mode = queryValue(request.query["hub.mode"]);
  const token = queryValue(request.query["hub.verify_token"]);
  const challenge = queryValue(request.query["hub.challenge"]);
  if (mode !== "subscribe" || token !== verifyToken || !challenge) {
    logWebhook("verification_rejected", {
      requestId,
      method: request.method,
      mode,
      tokenProvided: Boolean(token),
      tokenMatched: token === verifyToken,
      challengeProvided: Boolean(challenge),
      httpStatus: 403,
    });
    response.status(403).send("Webhook verification failed");
    return;
  }

  logWebhook("verification_succeeded", { requestId, method: request.method, httpStatus: 200 });
  response.status(200).type("text/plain").send(challenge);
});

whatsappMetaWebhookRouter.post("/", async (request, response) => {
  const requestId = randomUUID();
  const startedAt = Date.now();
  logWebhook("request_received", {
    requestId,
    method: request.method,
    contentType: request.header("content-type") ?? null,
    bodyBytes: Buffer.isBuffer(request.body) ? request.body.length : null,
    signatureProvided: Boolean(request.header("x-hub-signature-256")),
  });

  const appSecret = env.META_APP_SECRET;
  if (!appSecret) {
    logWebhook("request_rejected", { requestId, reason: "app_secret_unconfigured", httpStatus: 503, durationMs: Date.now() - startedAt });
    response.status(503).json({ message: "Meta webhook signature validation is not configured" });
    return;
  }

  if (!Buffer.isBuffer(request.body)) {
    logWebhook("request_rejected", { requestId, reason: "expected_raw_json_body", httpStatus: 400, durationMs: Date.now() - startedAt });
    response.status(400).json({ message: "Expected a JSON webhook payload" });
    return;
  }

  const signature = request.header("x-hub-signature-256") ?? "";
  const expectedSignature = `sha256=${createHmac("sha256", appSecret).update(request.body).digest("hex")}`;
  const received = Buffer.from(signature);
  const expected = Buffer.from(expectedSignature);
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    logWebhook("request_rejected", { requestId, reason: "invalid_signature", httpStatus: 401, durationMs: Date.now() - startedAt });
    response.status(401).json({ message: "Invalid Meta webhook signature" });
    return;
  }

  let payload: unknown;
  try {
    payload = JSON.parse(request.body.toString("utf8"));
  } catch {
    logWebhook("request_rejected", { requestId, reason: "invalid_json", httpStatus: 400, durationMs: Date.now() - startedAt });
    response.status(400).json({ message: "Invalid JSON webhook payload" });
    return;
  }

  const payloadSummary = summarizePayload(payload);
  logWebhook("payload_accepted", { requestId, ...payloadSummary });

  try {
    const processing = await processMetaWhatsappWebhook(payload as Parameters<typeof processMetaWhatsappWebhook>[0]);
    logWebhook("processing_succeeded", { requestId, ...processing, httpStatus: 200, durationMs: Date.now() - startedAt });
    response.sendStatus(200);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : "Unknown webhook processing error";
    console.error(JSON.stringify({
      scope: "meta_whatsapp_webhook",
      event: "processing_failed",
      requestId,
      error: errorMessage,
      httpStatus: 500,
      durationMs: Date.now() - startedAt,
    }));
    response.status(500).json({ message: "Could not process Meta WhatsApp webhook" });
  }
});
