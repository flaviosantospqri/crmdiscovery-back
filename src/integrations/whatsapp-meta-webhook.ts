import { createHmac, timingSafeEqual } from "node:crypto";
import { Router } from "express";
import { env } from "../config/env.js";
import { processMetaWhatsappWebhook } from "../modules/crm/whatsapp-meta.service.js";

export const whatsappMetaWebhookRouter = Router();

function queryValue(value: unknown) {
  return typeof value === "string" ? value : "";
}

whatsappMetaWebhookRouter.get("/", (request, response) => {
  const verifyToken = env.META_WEBHOOK_VERIFY_TOKEN;
  if (!verifyToken) {
    response.status(503).send("Meta webhook verification is not configured");
    return;
  }

  const mode = queryValue(request.query["hub.mode"]);
  const token = queryValue(request.query["hub.verify_token"]);
  const challenge = queryValue(request.query["hub.challenge"]);
  if (mode !== "subscribe" || token !== verifyToken || !challenge) {
    response.status(403).send("Webhook verification failed");
    return;
  }

  response.status(200).type("text/plain").send(challenge);
});

whatsappMetaWebhookRouter.post("/", async (request, response) => {
  const appSecret = env.META_APP_SECRET;
  if (!appSecret) {
    response.status(503).json({ message: "Meta webhook signature validation is not configured" });
    return;
  }

  if (!Buffer.isBuffer(request.body)) {
    response.status(400).json({ message: "Expected a JSON webhook payload" });
    return;
  }

  const signature = request.header("x-hub-signature-256") ?? "";
  const expectedSignature = `sha256=${createHmac("sha256", appSecret).update(request.body).digest("hex")}`;
  const received = Buffer.from(signature);
  const expected = Buffer.from(expectedSignature);
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    response.status(401).json({ message: "Invalid Meta webhook signature" });
    return;
  }

  let payload: unknown;
  try {
    payload = JSON.parse(request.body.toString("utf8"));
  } catch {
    response.status(400).json({ message: "Invalid JSON webhook payload" });
    return;
  }

  try {
    await processMetaWhatsappWebhook(payload as Parameters<typeof processMetaWhatsappWebhook>[0]);
    response.sendStatus(200);
  } catch (error) {
    console.error("Failed to process Meta WhatsApp webhook", error);
    response.status(500).json({ message: "Could not process Meta WhatsApp webhook" });
  }
});
