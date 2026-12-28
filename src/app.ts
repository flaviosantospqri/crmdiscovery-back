import cors from "cors";
import express from "express";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { env } from "./config/env.js";
import { getEmailStatus } from "./integrations/email.js";
import { getConfiguredWhatsappStatus } from "./integrations/whatsapp-cloud-api.js";
import { whatsappMetaWebhookRouter } from "./integrations/whatsapp-meta-webhook.js";
import { getWhatsappQrCodeDataUrl } from "./integrations/whatsapp.js";
import {
  adminLeadQuerySchema,
  adminLeadStatusSchema,
  adminLoginSchema,
  createCrmUserSchema,
  crmUserActiveSchema,
} from "./modules/admin/admin.schema.js";
import {
  isAdminConfigured,
  issueAdminToken,
  requireAdminAuth,
  requireAdminRole,
} from "./modules/admin/admin.auth.js";
import {
  authenticateCrmUser,
  createCrmUser,
  deleteCrmUser,
  ensureBootstrapAdmin,
  listCrmUsers,
  setCrmUserActive,
} from "./modules/admin/users.service.js";
import { changeLeadStatus, getAdminLeadDashboard } from "./modules/admin/admin.service.js";
import { createLeadSchema } from "./modules/leads/lead.schema.js";
import { createLead } from "./modules/leads/lead.service.js";
import {
  archiveLeadSchema,
  campaignSchema,
  crmLeadPatchSchema,
  emailTemplateSchema,
  interactionSchema,
  manualLeadSchema,
  prospectingSearchSchema,
  prospectingEnrichSchema,
  prospectingQualificationSchema,
  prospectingResultAddedSchema,
  whatsappMessageSchema,
  whatsappChatMessageSchema,
  whatsappPresentationSchema,
  whatsappRemoteJidSchema,
} from "./modules/crm/crm.schema.js";
import { enrichProspectWebsite, searchProspects } from "./modules/crm/prospecting.service.js";
import { generateWhatsappPresentation, qualifyProspect } from "./modules/crm/prospecting-intelligence.service.js";
import {
  listProspectingCollections,
  listProspectingResults,
  markProspectingResultAdded,
  normalizeProspectingSegment,
  saveProspectingQualification,
  storeProspectingResults,
} from "./modules/crm/prospecting-storage.service.js";
import {
  archiveCrmLead,
  createInteraction,
  deleteCrmLead,
  deleteTemplate,
  getCrmLead,
  getCampaign,
  listCampaigns,
  listEmailHistory,
  listCrmLeads,
  listTemplates,
  createManualCrmLead,
  patchCrmLead,
  saveTemplate,
  sendCampaign,
  sendLeadWhatsapp,
} from "./modules/crm/crm.service.js";
import {
  listWhatsappConversations,
  listWhatsappMessages,
  getWhatsappMedia,
  markWhatsappConversationRead,
  sendWhatsappConversationMessage,
  sendWhatsappConversationMedia,
} from "./modules/crm/whatsapp-chat.service.js";

export const app = express();

// Meta signatures are calculated over the exact request bytes, so this route
// must receive the raw body before the app-wide JSON parser runs.
app.use(
  "/api/integrations/whatsapp/meta/webhook",
  express.raw({ type: "application/json", limit: "1mb" }),
  whatsappMetaWebhookRouter,
);

app.use(
  cors({
    origin: env.CORS_ORIGIN === "*" ? true : env.CORS_ORIGIN.split(",").map((item) => item.trim()),
  }),
);
app.use(express.json());

const integrationEmailSchema = z.object({
  fromName: z.string().trim().min(1).max(160),
  from: z.string().trim().email().max(320),
  replyTo: z.string().trim().email().max(320).optional().or(z.literal("")),
  host: z.string().trim().min(1).max(255),
  port: z.coerce.number().int().positive().max(65535),
  secure: z.boolean(),
  user: z.string().trim().email().max(320),
  password: z.string().max(500).optional().default(""),
});

async function updateEnvironment(values: Record<string, string>) {
  const file = path.resolve(process.cwd(), ".env");
  const current = await readFile(file, "utf8");
  const lines = current.split(/\r?\n/);
  const remaining = lines.filter((line) => !Object.keys(values).some((key) => line.startsWith(`${key}=`)));
  await writeFile(file, `${remaining.filter(Boolean).join("\n")}\n${Object.entries(values).map(([key, value]) => `${key}=${value.replaceAll("\n", "")}`).join("\n")}\n`, "utf8");
}

function restartAfterResponse() {
  setTimeout(() => process.exit(0), 400);
}

app.get("/health", (_request, response) => {
  response.status(200).json({
    status: "ok",
    service: "discovery-service-backend",
    timestamp: new Date().toISOString(),
    admin: {
      configured: isAdminConfigured(),
    },
    email: getEmailStatus(),
    whatsapp: getConfiguredWhatsappStatus(),
  });
});

app.post("/api/admin/login", async (request, response) => {
  const parsed = adminLoginSchema.safeParse(request.body);

  if (!parsed.success) {
    response.status(400).json({
      message: "Invalid admin login payload",
      issues: parsed.error.flatten(),
    });
    return;
  }

  if (!isAdminConfigured()) {
    response.status(503).json({
      message: "Admin area is not configured",
    });
    return;
  }

  try {
    await ensureBootstrapAdmin();
    const user = await authenticateCrmUser(parsed.data.username, parsed.data.password);
    if (!user) {
      response.status(401).json({ message: "Invalid username or password" });
      return;
    }
    response.status(200).json({
      token: issueAdminToken(user.username),
      user: { username: user.username, displayName: user.displayName, role: user.role },
    });
  } catch (error) {
    response.status(503).json({ message: "Could not authenticate CRM user", error: error instanceof Error ? error.message : "Unknown error" });
  }
});

app.get("/api/admin/users", requireAdminAuth, requireAdminRole, async (_request, response) => {
  try { response.json({ users: await listCrmUsers() }); }
  catch (error) { response.status(500).json({ message: error instanceof Error ? error.message : "Could not list users" }); }
});

app.post("/api/admin/users", requireAdminAuth, requireAdminRole, async (request, response) => {
  const parsed = createCrmUserSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ message: "Invalid user payload", issues: parsed.error.flatten() }); return; }
  try { response.status(201).json({ user: await createCrmUser(parsed.data) }); }
  catch (error) {
    const code = (error as { code?: string }).code;
    response.status(code === "23505" ? 409 : 500).json({ message: code === "23505" ? "Username or e-mail is already registered" : "Could not create user" });
  }
});

app.patch("/api/admin/users/:userId", requireAdminAuth, requireAdminRole, async (request, response) => {
  const parsed = crmUserActiveSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ message: "Invalid user update" }); return; }
  const user = await setCrmUserActive(String(request.params.userId), parsed.data.isActive);
  if (!user) { response.status(409).json({ message: "User not found or this is the last active administrator" }); return; }
  response.json({ user });
});

app.delete("/api/admin/users/:userId", requireAdminAuth, requireAdminRole, async (request, response) => {
  if (String(request.params.userId) === request.adminUser?.id) { response.status(400).json({ message: "You cannot delete your own account" }); return; }
  const result = await deleteCrmUser(String(request.params.userId));
  if (result === "missing") { response.status(404).json({ message: "User not found" }); return; }
  if (result === "last_admin") { response.status(409).json({ message: "Cannot delete the last active administrator" }); return; }
  response.status(204).end();
});

app.get("/api/admin/session", requireAdminAuth, (request, response) => {
  response.status(200).json({
    user: request.adminUser,
    email: getEmailStatus(),
    whatsapp: getConfiguredWhatsappStatus(),
  });
});

app.get("/api/admin/whatsapp/qr", requireAdminAuth, (_request, response) => {
  const qrCodeDataUrl = getWhatsappQrCodeDataUrl();

  response.status(200).json({
    qrCodeDataUrl,
    email: getEmailStatus(),
    whatsapp: getConfiguredWhatsappStatus(),
  });
});

app.put("/api/admin/integrations/email", requireAdminAuth, async (request, response) => {
  const parsed = integrationEmailSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ message: "Configuração de e-mail inválida.", issues: parsed.error.flatten() }); return; }
  const value = parsed.data;
  try {
    const changes: Record<string, string> = {
      EMAIL_NOTIFICATIONS_ENABLED: "true",
      EMAIL_FROM_NAME: value.fromName,
      EMAIL_FROM: value.from,
      EMAIL_REPLY_TO: value.replyTo || value.from,
      ZOHO_SMTP_HOST: value.host,
      ZOHO_SMTP_PORT: String(value.port),
      ZOHO_SMTP_SECURE: String(value.secure),
      ZOHO_SMTP_USER: value.user,
    };
    if (value.password) changes.ZOHO_SMTP_PASS = value.password;
    await updateEnvironment(changes);
    response.json({ message: "Configuração salva. O serviço será reiniciado para aplicar o novo SMTP." });
    restartAfterResponse();
  } catch (error) { response.status(500).json({ message: error instanceof Error ? error.message : "Não foi possível salvar a configuração." }); }
});

app.post("/api/admin/integrations/whatsapp/reset", requireAdminAuth, async (_request, response) => {
  try {
    await rm(path.resolve(process.cwd(), env.WHATSAPP_BAILEYS_AUTH_DIR), { recursive: true, force: true });
    response.json({ message: "Sessão removida. O serviço será reiniciado para gerar um novo QR Code." });
    restartAfterResponse();
  } catch (error) { response.status(500).json({ message: error instanceof Error ? error.message : "Não foi possível reiniciar a sessão." }); }
});

app.get("/api/admin/leads", requireAdminAuth, async (request, response) => {
  const parsed = adminLeadQuerySchema.safeParse(request.query);

  if (!parsed.success) {
    response.status(400).json({
      message: "Invalid lead query",
      issues: parsed.error.flatten(),
    });
    return;
  }

  try {
    const dashboard = await getAdminLeadDashboard(parsed.data);
    response.status(200).json(dashboard);
  } catch (error) {
    response.status(500).json({
      message: "Failed to load admin leads",
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

app.patch("/api/admin/leads/:leadId/status", requireAdminAuth, async (request, response) => {
  const statusParsed = adminLeadStatusSchema.safeParse(request.body?.status);
  const leadIdParam = Array.isArray(request.params.leadId)
    ? request.params.leadId[0]
    : request.params.leadId;

  if (!statusParsed.success) {
    response.status(400).json({
      message: "Invalid lead status",
      issues: statusParsed.error.flatten(),
    });
    return;
  }

  if (!leadIdParam) {
    response.status(400).json({
      message: "Lead id is required",
    });
    return;
  }

  try {
    const updatedLead = await changeLeadStatus({
      leadId: leadIdParam,
      status: statusParsed.data,
    });

    if (!updatedLead) {
      response.status(404).json({
        message: "Lead not found",
      });
      return;
    }

    response.status(200).json({
      lead: updatedLead,
    });
  } catch (error) {
    response.status(500).json({
      message: "Failed to update lead status",
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

// Commercial CRM API. These routes operate on the original leads table; no lead data is duplicated.
app.get("/api/admin/crm/leads", requireAdminAuth, async (request, response) => {
  try { response.json({ leads: await listCrmLeads(request.query.archived === "true") }); }
  catch (error) { response.status(500).json({ message: "Failed to load CRM leads", error: error instanceof Error ? error.message : "Unknown error" }); }
});
app.get("/api/admin/crm/leads/:leadId", requireAdminAuth, async (request, response) => {
  const lead = await getCrmLead(String(request.params.leadId));
  if (!lead) { response.status(404).json({ message: "Lead not found" }); return; }
  response.json({ lead });
});
app.patch("/api/admin/crm/leads/:leadId", requireAdminAuth, async (request, response) => {
  const parsed = crmLeadPatchSchema.safeParse(request.body); if (!parsed.success) { response.status(400).json({ message: "Invalid CRM lead payload", issues: parsed.error.flatten() }); return; }
  const lead = await patchCrmLead(String(request.params.leadId), parsed.data, request.adminUser?.username ?? "Admin");
  if (!lead) { response.status(404).json({ message: "Lead not found" }); return; } response.json({ lead });
});
app.post("/api/admin/crm/leads/:leadId/archive", requireAdminAuth, async (request, response) => {
  const parsed = archiveLeadSchema.safeParse(request.body); if (!parsed.success) { response.status(400).json({ message: "Invalid archive payload" }); return; }
  const lead = await archiveCrmLead(String(request.params.leadId), parsed.data.reason, request.adminUser?.username ?? "Admin"); if (!lead) { response.status(404).json({ message: "Lead not found" }); return; } response.json({ lead });
});
app.post("/api/admin/crm/leads/:leadId/restore", requireAdminAuth, async (request, response) => { const lead = await archiveCrmLead(String(request.params.leadId), "", request.adminUser?.username ?? "Admin", true); if (!lead) { response.status(404).json({ message: "Lead not found" }); return; } response.json({ lead }); });
app.delete("/api/admin/crm/leads/:leadId", requireAdminAuth, async (request, response) => { const deleted = await deleteCrmLead(String(request.params.leadId)); if (!deleted) { response.status(404).json({ message: "Lead not found" }); return; } response.status(204).end(); });
app.post("/api/admin/crm/leads/:leadId/interactions", requireAdminAuth, async (request, response) => { const parsed=interactionSchema.safeParse(request.body); if(!parsed.success){response.status(400).json({message:"Invalid interaction payload"});return;} const lead=await createInteraction(String(request.params.leadId),parsed.data,request.adminUser?.username??"Admin"); if(!lead){response.status(404).json({message:"Lead not found"});return;} response.json({lead}); });
app.post("/api/admin/crm/leads", requireAdminAuth, async (request, response) => { const parsed=manualLeadSchema.safeParse(request.body); if(!parsed.success){response.status(400).json({message:"Invalid manual lead payload",issues:parsed.error.flatten()});return;} const lead=await createManualCrmLead(parsed.data,request.adminUser?.username??"Admin"); response.status(201).json({lead}); });
app.get("/api/admin/prospecting/collections", requireAdminAuth, async (_request,response)=>{
  try { response.json({ collections: await listProspectingCollections() }); }
  catch(error) { console.error("Failed to list prospecting collections",error); response.status(500).json({message:"Não foi possível carregar os nichos salvos."}); }
});
app.get("/api/admin/prospecting/results", requireAdminAuth, async (request,response)=>{
  const segment=typeof request.query.segmentKey==="string"?request.query.segmentKey:"";
  if(!segment){response.status(400).json({message:"Informe o nicho da prospecção."});return;}
  try { response.json({ opportunities: await listProspectingResults(segment) }); }
  catch(error) { console.error("Failed to list prospecting results",error); response.status(500).json({message:"Não foi possível carregar esta lista de prospecção."}); }
});
app.post("/api/admin/prospecting/search", requireAdminAuth, async (request, response) => {
  const parsed = prospectingSearchSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ message: "Invalid prospecting search", issues: parsed.error.flatten() }); return; }
  try {
    const result=await searchProspects(parsed.data);
    await storeProspectingResults(parsed.data.segment,result.opportunities);
    const opportunities=await listProspectingResults(normalizeProspectingSegment(parsed.data.segment));
    response.json({...result,opportunities,segmentKey:normalizeProspectingSegment(parsed.data.segment)});
  } catch (error) { response.status(502).json({ message: error instanceof Error ? error.message : "Não foi possível consultar a fonte aberta." }); }
});
app.post("/api/admin/prospecting/results/:resultId/added", requireAdminAuth, async (request,response)=>{
  const resultId=z.string().uuid().safeParse(request.params.resultId);
  const parsed=prospectingResultAddedSchema.safeParse(request.body);
  if(!resultId.success||!parsed.success){response.status(400).json({message:"Dados de inclusão da prospecção inválidos."});return;}
  const updated=await markProspectingResultAdded(resultId.data,parsed.data.leadId,parsed.data.destination);
  if(!updated){response.status(404).json({message:"Resultado de prospecção não encontrado."});return;}
  response.status(204).end();
});
app.post("/api/admin/prospecting/enrich", requireAdminAuth, async (request, response) => { const parsed = prospectingEnrichSchema.safeParse(request.body); if (!parsed.success) { response.status(400).json({ message: "Informe uma URL válida." }); return; } try { response.json({ enrichment: await enrichProspectWebsite(parsed.data.website) }); } catch (error) { response.status(400).json({ message: error instanceof Error ? error.message : "Não foi possível consultar este site." }); } });
app.post("/api/admin/prospecting/qualify", requireAdminAuth, async (request, response) => {
  const parsed = prospectingQualificationSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ message: "Dados da empresa inválidos para a pesquisa." }); return; }
  try {
    const qualification=await qualifyProspect(parsed.data);
    if(parsed.data.prospectResultId) await saveProspectingQualification(parsed.data.prospectResultId,parsed.data.segment,qualification);
    response.json({ qualification });
  }
  catch (error) {
    const message = error instanceof Error ? error.message : "Não foi possível pesquisar esta empresa com o Gemini.";
    response.status(message.startsWith("GEMINI_API_KEY") ? 503 : 502).json({ message });
  }
});
app.post("/api/admin/crm/leads/:leadId/whatsapp", requireAdminAuth, async (request, response) => { const parsed=whatsappMessageSchema.safeParse(request.body); if(!parsed.success){response.status(400).json({message:"Invalid WhatsApp payload"});return;} const result=await sendLeadWhatsapp(String(request.params.leadId),parsed.data.message,request.adminUser?.username??"Admin"); if(!result){response.status(404).json({message:"Lead not found"});return;} response.status(result.status === "failed" ? 502 : 200).json({result}); });
app.post("/api/admin/crm/whatsapp/presentation", requireAdminAuth, async (request,response)=>{
  const parsed=whatsappPresentationSchema.safeParse(request.body);
  if(!parsed.success){response.status(400).json({message:"Informe os dados da empresa e do contato."});return;}
  try { response.json(await generateWhatsappPresentation(parsed.data)); }
  catch(error) {
    const message=error instanceof Error?error.message:"Não foi possível gerar a apresentação com Gemini.";
    response.status(message.includes("GEMINI_API_KEY não está configurada")?503:502).json({message});
  }
});
app.get("/api/admin/crm/whatsapp/conversations", requireAdminAuth, async (_request,response)=>{
  try {
    response.json({ conversations: await listWhatsappConversations() });
  } catch (error) {
    console.error("Failed to list WhatsApp conversations", error);
    response.status(500).json({ message: "Não foi possível carregar as conversas do WhatsApp." });
  }
});
app.get("/api/admin/crm/whatsapp/conversations/:remoteJid/messages", requireAdminAuth, async (request,response)=>{
  const parsed=whatsappRemoteJidSchema.safeParse(request.params.remoteJid);
  if(!parsed.success){response.status(400).json({message:"Conversa WhatsApp inválida."});return;}
  try {
    response.json({ messages: await listWhatsappMessages(parsed.data) });
  } catch (error) {
    console.error("Failed to list WhatsApp messages", error);
    response.status(500).json({ message: "Não foi possível carregar as mensagens desta conversa." });
  }
});
app.get("/api/admin/crm/whatsapp/conversations/:remoteJid/messages/:messageId/media", requireAdminAuth, async (request,response)=>{
  const target=whatsappRemoteJidSchema.safeParse(request.params.remoteJid);
  if(!target.success){response.status(400).json({message:"Conversa WhatsApp inválida."});return;}
  try {
    const media=await getWhatsappMedia(target.data,String(request.params.messageId));
    if(!media){response.status(404).json({message:"Esta mensagem não contém mídia disponível."});return;}
    response.setHeader("Content-Type",media.mimeType);
    response.setHeader("Cache-Control","private, max-age=300");
    response.send(media.buffer);
  } catch(error) {
    response.status(502).json({message:error instanceof Error?error.message:"Não foi possível carregar a mídia do WhatsApp."});
  }
});
app.post("/api/admin/crm/whatsapp/conversations/:remoteJid/read", requireAdminAuth, async (request,response)=>{
  const parsed=whatsappRemoteJidSchema.safeParse(request.params.remoteJid);
  if(!parsed.success){response.status(400).json({message:"Conversa WhatsApp inválida."});return;}
  try {
    await markWhatsappConversationRead(parsed.data);
    response.status(204).end();
  } catch (error) {
    console.error("Failed to mark WhatsApp conversation as read", error);
    response.status(500).json({ message: "Não foi possível atualizar a leitura da conversa." });
  }
});
app.post("/api/admin/crm/whatsapp/conversations/:remoteJid/messages", requireAdminAuth, async (request,response)=>{
  const target=whatsappRemoteJidSchema.safeParse(request.params.remoteJid);
  const parsed=whatsappChatMessageSchema.safeParse(request.body);
  if(!target.success || !parsed.success){response.status(400).json({message:"Conversa ou mensagem inválida."});return;}
  try {
    const message=await sendWhatsappConversationMessage(target.data,parsed.data.message,request.adminUser?.username??"Admin");
    response.json({ message });
  } catch(error) {
    response.status(502).json({message:error instanceof Error ? error.message : "Não foi possível enviar a mensagem."});
  }
});
app.post("/api/admin/crm/whatsapp/conversations/:remoteJid/media", requireAdminAuth, express.raw({type:["image/*","video/*","audio/*","application/*","text/*"],limit:"20mb"}), async (request,response)=>{
  const target=whatsappRemoteJidSchema.safeParse(request.params.remoteJid);
  if(!target.success||!Buffer.isBuffer(request.body)){response.status(400).json({message:"Conversa ou arquivo inválido."});return;}
  const mimeType=String(request.headers["content-type"]||"application/octet-stream").split(";")[0].toLowerCase();
  const fileName=decodeURIComponent(String(request.headers["x-file-name"]||"anexo")).replace(/[\\/\0-\x1f]/g,"_").slice(0,180)||"anexo";
  const kind=mimeType.startsWith("image/")?"image":mimeType.startsWith("video/")?"video":mimeType.startsWith("audio/")?"audio":"document";
  if(mimeType==="image/gif") {response.status(415).json({message:"A Meta não aceita GIF como imagem. Envie a animação convertida para MP4."});return;}
  try {
    const message=await sendWhatsappConversationMedia(target.data,request.body,mimeType,fileName,kind,request.adminUser?.username??"Admin");
    response.status(message.status === "failed" ? 502 : 200).json({message});
  } catch(error) {
    response.status(502).json({message:error instanceof Error?error.message:"Não foi possível enviar o arquivo."});
  }
});
app.get("/api/admin/crm/email-templates", requireAdminAuth, async (_request,response)=>{response.json({templates:await listTemplates()});});
app.post("/api/admin/crm/email-templates", requireAdminAuth, async (request,response)=>{const parsed=emailTemplateSchema.safeParse(request.body);if(!parsed.success){response.status(400).json({message:"Invalid template payload"});return;}response.status(201).json({id:await saveTemplate(parsed.data,request.adminUser?.username??"Admin")});});
app.patch("/api/admin/crm/email-templates/:id", requireAdminAuth, async (request,response)=>{const parsed=emailTemplateSchema.safeParse(request.body);if(!parsed.success){response.status(400).json({message:"Invalid template payload"});return;}response.json({id:await saveTemplate(parsed.data,request.adminUser?.username??"Admin",String(request.params.id))});});
app.delete("/api/admin/crm/email-templates/:id", requireAdminAuth, async (request,response)=>{await deleteTemplate(String(request.params.id));response.status(204).end();});
app.get("/api/admin/crm/email-campaigns", requireAdminAuth, async (_request,response)=>{response.json({campaigns:await listCampaigns()});});
app.get("/api/admin/crm/email-history", requireAdminAuth, async (request,response)=>{response.json({items:await listEmailHistory(typeof request.query.search === "string" ? request.query.search : "")});});
app.get("/api/admin/crm/email-campaigns/:id", requireAdminAuth, async (request,response)=>{const campaign=await getCampaign(String(request.params.id));if(!campaign){response.status(404).json({message:"Campaign not found"});return;}response.json({campaign});});
app.post("/api/admin/crm/email-campaigns", requireAdminAuth, async (request,response)=>{const parsed=campaignSchema.safeParse(request.body);if(!parsed.success){response.status(400).json({message:"Invalid campaign payload",issues:parsed.error.flatten()});return;}response.status(201).json({campaign:await sendCampaign(parsed.data,request.adminUser?.username??"Admin")});});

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
      emailNotificationStatus: result.emailNotificationStatus,
      autoReplyStatus: result.autoReplyStatus,
    });
  } catch (error) {
    response.status(500).json({
      message: "Failed to create lead",
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});
