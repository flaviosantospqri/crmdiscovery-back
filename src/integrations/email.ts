import { randomUUID } from "node:crypto";
import { env } from "../config/env.js";
import type { LeadRecord } from "../modules/leads/lead.repository.js";

const EMAIL_PROVIDER = "zoho-mail-api";

export type EmailNotificationResult =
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

let cachedAccessToken: { value: string; expiresAt: number } | null = null;

function isZohoMailApiConfigured() {
  return Boolean(env.EMAIL_FROM && env.ZOHO_MAIL_ACCOUNT_ID && env.ZOHO_OAUTH_CLIENT_ID && env.ZOHO_OAUTH_CLIENT_SECRET && env.ZOHO_OAUTH_REFRESH_TOKEN);
}

function getInternalRecipients() {
  return (env.EMAIL_INTERNAL_TO ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function isEmailConfigured() {
  return isZohoMailApiConfigured() && getInternalRecipients().length > 0;
}

async function getZohoAccessToken(forceRefresh = false) {
  if (!forceRefresh && cachedAccessToken && cachedAccessToken.expiresAt > Date.now() + 60_000) return cachedAccessToken.value;
  if (!env.ZOHO_OAUTH_CLIENT_ID || !env.ZOHO_OAUTH_CLIENT_SECRET || !env.ZOHO_OAUTH_REFRESH_TOKEN) {
    throw new Error("Zoho Mail API OAuth credentials are not configured");
  }
  const tokenUrl = new URL("/oauth/v2/token", env.ZOHO_ACCOUNTS_BASE_URL);
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: env.ZOHO_OAUTH_REFRESH_TOKEN,
    client_id: env.ZOHO_OAUTH_CLIENT_ID,
    client_secret: env.ZOHO_OAUTH_CLIENT_SECRET,
  });
  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body,
    signal: AbortSignal.timeout(15_000),
  });
  const raw = await response.text();
  let payload: { access_token?: string; expires_in?: number; expires_in_sec?: number; error?: string } = {};
  try { payload = JSON.parse(raw) as typeof payload; } catch { /* Report a status-based error below. */ }
  if (!response.ok || !payload.access_token) {
    throw new Error(`Zoho OAuth token refresh failed: ${payload.error || `HTTP ${response.status}`}`);
  }
  const lifetimeSeconds = Number(payload.expires_in_sec || payload.expires_in || 3600);
  cachedAccessToken = { value: payload.access_token, expiresAt: Date.now() + lifetimeSeconds * 1000 };
  return payload.access_token;
}

async function sendZohoMailApi(params: { to: string; subject: string; content: string; mailFormat: "html" | "plaintext" }) {
  if (!env.ZOHO_MAIL_ACCOUNT_ID || !env.EMAIL_FROM) throw new Error("Zoho Mail API sender account is not configured");
  const apiUrl = new URL(`/api/accounts/${encodeURIComponent(env.ZOHO_MAIL_ACCOUNT_ID)}/messages`, env.ZOHO_MAIL_API_BASE_URL);
  const requestBody = {
    fromAddress: env.EMAIL_FROM,
    toAddress: params.to,
    subject: params.subject,
    content: params.content,
    mailFormat: params.mailFormat,
    askReceipt: "no",
  };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const accessToken = await getZohoAccessToken(attempt > 0);
    const response = await fetch(apiUrl, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: `Zoho-oauthtoken ${accessToken}` },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(20_000),
    });
    const raw = await response.text();
    if (response.status === 401 && attempt === 0) {
      cachedAccessToken = null;
      continue;
    }
    if (!response.ok) throw new Error(`Zoho Mail API returned HTTP ${response.status}: ${raw.slice(0, 600)}`);
    let parsed: unknown = null;
    try { parsed = raw ? JSON.parse(raw) as unknown : null; } catch { parsed = raw; }
    if (parsed && typeof parsed === "object") {
      const status = (parsed as { status?: { code?: unknown; description?: unknown } }).status;
      if (status && typeof status.code === "number" && status.code !== 200 && status.code !== 201) {
        throw new Error(`Zoho Mail API rejected the message (${status.code}): ${String(status.description || raw).slice(0, 600)}`);
      }
    }
    return parsed;
  }
  throw new Error("Zoho Mail API authorization failed after refreshing the access token");
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatOptionalField(label: string, value: string) {
  return `${label}: ${value.trim() || "Não informado"}`;
}

function buildLeadSummaryLines(lead: LeadRecord) {
  return [
    `Lead: ${lead.fullName}`,
    `Empresa: ${lead.companyName}`,
    `Email: ${lead.email}`,
    formatOptionalField("Telefone", lead.phone),
    formatOptionalField("Projeto", lead.projectName),
    `Modalidade: ${lead.serviceType}`,
    `Fase: ${lead.projectStage}`,
    `Prazo: ${lead.desiredTimeline}`,
    `Orçamento: ${lead.budgetRange}`,
    `Prioridades: ${lead.priorities.length > 0 ? lead.priorities.join(", ") : "Não informadas"}`,
    `Objetivo: ${lead.projectGoal}`,
    `Desafio: ${lead.challengeDescription}`,
    formatOptionalField("Usuários estimados", lead.estimatedUsers),
    formatOptionalField("Integrações", lead.integrations),
    formatOptionalField("Sistema atual", lead.currentSystemDetails),
    formatOptionalField("Prioridades de MVP", lead.mvpPriorities),
    `Origem: ${lead.source}`,
    `Tipo de conversão: ${lead.conversionType}`,
    formatOptionalField("URL de origem", lead.landingUrl),
    formatOptionalField("UTM source", lead.utmSource),
    formatOptionalField("UTM medium", lead.utmMedium),
    formatOptionalField("UTM campaign", lead.utmCampaign),
    formatOptionalField("UTM term", lead.utmTerm),
    formatOptionalField("UTM content", lead.utmContent),
    formatOptionalField("Referrer", lead.referrer),
    `Criado em: ${new Date(lead.createdAt).toLocaleString("pt-BR")}`,
  ];
}

function buildInternalLeadHtml(lead: LeadRecord) {
  const lines = buildLeadSummaryLines(lead);

  return `
    <div style="font-family: Arial, sans-serif; background: #09090f; color: #f5f5f5; padding: 24px;">
      <div style="max-width: 720px; margin: 0 auto; border: 1px solid #23232b; background: #11111a; padding: 24px;">
        <p style="margin: 0 0 8px; color: #cefc44; font-size: 12px; letter-spacing: 0.18em; text-transform: uppercase;">
          Novo lead
        </p>
        <h1 style="margin: 0 0 12px; font-size: 28px; line-height: 1.1;">${escapeHtml(lead.fullName)}</h1>
        <p style="margin: 0 0 24px; color: #b6b6cc; font-size: 15px;">
          ${escapeHtml(lead.companyName)} preencheu o formulário da landing page.
        </p>
        <table style="width: 100%; border-collapse: collapse;">
          <tbody>
            ${lines
              .map((line) => {
                const [label, ...valueParts] = line.split(": ");
                return `
                  <tr>
                    <td style="padding: 12px 0; border-top: 1px solid #23232b; color: #cefc44; width: 180px; vertical-align: top;">
                      ${escapeHtml(label)}
                    </td>
                    <td style="padding: 12px 0; border-top: 1px solid #23232b; color: #f5f5f5;">
                      ${escapeHtml(valueParts.join(": "))}
                    </td>
                  </tr>
                `;
              })
              .join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function buildAutoReplyHtml(lead: LeadRecord) {
  return `
    <div style="font-family: Arial, sans-serif; background: #09090f; color: #f5f5f5; padding: 24px;">
      <div style="max-width: 680px; margin: 0 auto; border: 1px solid #23232b; background: #11111a; padding: 24px;">
        <p style="margin: 0 0 8px; color: #cefc44; font-size: 12px; letter-spacing: 0.18em; text-transform: uppercase;">
          Discovery By Fllatech
        </p>
        <h1 style="margin: 0 0 16px; font-size: 28px; line-height: 1.1;">Recebemos sua solicitação</h1>
        <p style="margin: 0 0 12px; color: #d7d7e3; font-size: 15px; line-height: 1.7;">
          Olá, ${escapeHtml(lead.fullName)}.
        </p>
        <p style="margin: 0 0 12px; color: #d7d7e3; font-size: 15px; line-height: 1.7;">
          Recebemos sua solicitação de proposta e vamos analisar o contexto enviado para retornar os próximos passos.
        </p>
        <p style="margin: 0 0 20px; color: #d7d7e3; font-size: 15px; line-height: 1.7;">
          Empresa informada: <strong>${escapeHtml(lead.companyName)}</strong><br />
          Modalidade: <strong>${escapeHtml(lead.serviceType)}</strong>
        </p>
        <div style="border-left: 3px solid #cefc44; padding-left: 16px; color: #b6b6cc; font-size: 14px; line-height: 1.7;">
          Este e-mail confirma apenas o recebimento da solicitação. O retorno comercial será feito pela equipe em seguida.
        </div>
      </div>
    </div>
  `;
}

function describeError(error: unknown) {
  if (error instanceof Error) {
    return error.message;
  }

  return "Unknown email provider error";
}

export function getEmailStatus() {
  return {
    enabled: env.EMAIL_NOTIFICATIONS_ENABLED,
    provider: env.EMAIL_NOTIFICATIONS_ENABLED ? EMAIL_PROVIDER : "disabled",
    configured: isEmailConfigured(),
    commercialConfigured: isZohoMailApiConfigured(),
    internalRecipients: getInternalRecipients().length,
    autoReplyEnabled: env.EMAIL_AUTO_REPLY_ENABLED,
    fromName: env.EMAIL_FROM_NAME || "",
    from: env.EMAIL_FROM || "",
    replyTo: env.EMAIL_REPLY_TO || "",
    apiBaseUrl: env.ZOHO_MAIL_API_BASE_URL,
    accountConfigured: Boolean(env.ZOHO_MAIL_ACCOUNT_ID),
    oauthConfigured: Boolean(env.ZOHO_OAUTH_CLIENT_ID && env.ZOHO_OAUTH_CLIENT_SECRET && env.ZOHO_OAUTH_REFRESH_TOKEN),
    oauthClientConfigured: Boolean(env.ZOHO_OAUTH_CLIENT_ID),
    oauthSecretConfigured: Boolean(env.ZOHO_OAUTH_CLIENT_SECRET),
    oauthRefreshTokenConfigured: Boolean(env.ZOHO_OAUTH_REFRESH_TOKEN),
  };
}

export async function notifyInternalLeadEmail(lead: LeadRecord): Promise<EmailNotificationResult> {
  if (!env.EMAIL_NOTIFICATIONS_ENABLED) {
    return {
      provider: EMAIL_PROVIDER,
      status: "skipped",
      reason: "Email notifications are disabled",
    };
  }

  if (!isEmailConfigured()) {
    return {
      provider: EMAIL_PROVIDER,
      status: "skipped",
      reason: "Configure EMAIL_FROM, EMAIL_INTERNAL_TO, ZOHO_MAIL_ACCOUNT_ID and Zoho OAuth credentials",
    };
  }

  try {
    const responseBody = [];
    for (const recipient of getInternalRecipients()) {
      responseBody.push(await sendZohoMailApi({
        to: recipient,
        subject: `${env.EMAIL_SUBJECT_PREFIX}: ${lead.fullName} | ${lead.companyName}`,
        content: buildInternalLeadHtml(lead),
        mailFormat: "html",
      }));
    }

    return {
      provider: EMAIL_PROVIDER,
      status: "sent",
      responseBody,
    };
  } catch (error) {
    return {
      provider: EMAIL_PROVIDER,
      status: "failed",
      errorMessage: describeError(error),
    };
  }
}

export async function sendLeadAutoReply(lead: LeadRecord): Promise<EmailNotificationResult> {
  if (!env.EMAIL_NOTIFICATIONS_ENABLED || !env.EMAIL_AUTO_REPLY_ENABLED) {
    return {
      provider: EMAIL_PROVIDER,
      status: "skipped",
      reason: "Lead auto reply is disabled",
    };
  }

  if (!isZohoMailApiConfigured()) {
    return {
      provider: EMAIL_PROVIDER,
      status: "skipped",
      reason: "Configure EMAIL_FROM, ZOHO_MAIL_ACCOUNT_ID and Zoho OAuth credentials",
    };
  }

  try {
    const responseBody = await sendZohoMailApi({
      to: lead.email,
      subject: "Recebemos sua solicitação de proposta",
      content: buildAutoReplyHtml(lead),
      mailFormat: "html",
    });

    return {
      provider: EMAIL_PROVIDER,
      status: "sent",
      responseBody,
    };
  } catch (error) {
    return {
      provider: EMAIL_PROVIDER,
      status: "failed",
      errorMessage: describeError(error),
    };
  }
}

export async function sendCommercialEmail(params: {
  to: string;
  subject: string;
  html: string;
  logContext?: { campaignId: string; leadId: string };
}) {
  const attemptId = randomUUID();
  const startedAt = Date.now();

  if (!env.EMAIL_NOTIFICATIONS_ENABLED || !isZohoMailApiConfigured()) {
    console.info(JSON.stringify({
      scope: "crm_email",
      event: "provider_send_skipped",
      attemptId,
      ...params.logContext,
      reason: "zoho_mail_api_not_configured_or_disabled",
      enabled: env.EMAIL_NOTIFICATIONS_ENABLED,
      hasFrom: Boolean(env.EMAIL_FROM),
      hasAccountId: Boolean(env.ZOHO_MAIL_ACCOUNT_ID),
      hasOAuthClientId: Boolean(env.ZOHO_OAUTH_CLIENT_ID),
      hasOAuthClientSecret: Boolean(env.ZOHO_OAUTH_CLIENT_SECRET),
      hasOAuthRefreshToken: Boolean(env.ZOHO_OAUTH_REFRESH_TOKEN),
      durationMs: Date.now() - startedAt,
    }));
    return { provider: EMAIL_PROVIDER, status: "skipped" as const, reason: "Commercial email is not configured" };
  }

  console.info(JSON.stringify({
    scope: "crm_email",
    event: "provider_send_started",
    attemptId,
    ...params.logContext,
    provider: EMAIL_PROVIDER,
    apiHost: new URL(env.ZOHO_MAIL_API_BASE_URL).host,
    accountIdConfigured: Boolean(env.ZOHO_MAIL_ACCOUNT_ID),
  }));

  try {
    const responseBody = await sendZohoMailApi({
      to: params.to,
      subject: params.subject,
      content: params.html,
      mailFormat: "html",
    });

    console.info(JSON.stringify({
      scope: "crm_email",
      event: "provider_send_completed",
      attemptId,
      ...params.logContext,
      provider: EMAIL_PROVIDER,
      status: "sent",
      durationMs: Date.now() - startedAt,
    }));
    return { provider: EMAIL_PROVIDER, status: "sent" as const, messageId: extractZohoMessageId(responseBody) };
  } catch (error) {
    console.error(JSON.stringify({
      scope: "crm_email",
      event: "provider_send_failed",
      attemptId,
      ...params.logContext,
      provider: EMAIL_PROVIDER,
      apiHost: new URL(env.ZOHO_MAIL_API_BASE_URL).host,
      errorName: error instanceof Error ? error.name : "UnknownError",
      errorMessage: describeError(error),
      durationMs: Date.now() - startedAt,
    }));
    return { provider: EMAIL_PROVIDER, status: "failed" as const, errorMessage: describeError(error) };
  }
}

function extractZohoMessageId(responseBody: unknown) {
  if (!responseBody || typeof responseBody !== "object") return undefined;
  const data = (responseBody as { data?: unknown }).data;
  if (Array.isArray(data) && data[0] && typeof data[0] === "object") {
    const messageId = (data[0] as { messageId?: unknown }).messageId;
    return typeof messageId === "string" ? messageId : undefined;
  }
  if (data && typeof data === "object") {
    const messageId = (data as { messageId?: unknown }).messageId;
    return typeof messageId === "string" ? messageId : undefined;
  }
  return undefined;
}
