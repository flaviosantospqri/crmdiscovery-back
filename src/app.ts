import cors from "cors";
import express from "express";
import { env } from "./config/env.js";
import { getWhatsappStatus } from "./integrations/whatsapp.js";
import { createLeadSchema } from "./modules/leads/lead.schema.js";
import { createLead } from "./modules/leads/lead.service.js";

export const app = express();

app.use(
  cors({
    origin: env.CORS_ORIGIN === "*" ? true : env.CORS_ORIGIN.split(",").map((item) => item.trim()),
  }),
);
app.use(express.json());

app.get("/health", (_request, response) => {
  response.status(200).json({
    status: "ok",
    service: "discovery-service-backend",
    timestamp: new Date().toISOString(),
    whatsapp: getWhatsappStatus(),
  });
});

app.post("/api/leads", async (request, response) => {
  const parsed = createLeadSchema.safeParse(request.body);

  if (!parsed.success) {
    response.status(400).json({
      message: "Invalid lead payload",
      issues: parsed.error.flatten(),
    });
    return;
  }

  try {
    const result = await createLead(parsed.data);
    response.status(201).json({
      message: "Lead created successfully",
      leadId: result.lead.id,
      notificationStatus: result.notificationStatus,
    });
  } catch (error) {
    response.status(500).json({
      message: "Failed to create lead",
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});
