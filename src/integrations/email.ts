import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
import { env } from "../config/env.js";
import type { LeadRecord } from "../modules/leads/lead.repository.js";

const EMAIL_PROVIDER = "zoho-smtp";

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

let transporter: nodemailer.Transporter | null = null;

function formatMailboxAddress(name: string | undefined, email: string | undefined) {
  if (!email) {
    return undefined;
  }

  if (!name) {
    return email;
  }

  return `"${name.replaceAll('"', '\\"')}" <${email}>`;
}

function getInternalRecipients() {
  return (env.EMAIL_INTERNAL_TO ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function isEmailConfigured() {
  return Boolean(env.EMAIL_FROM && env.ZOHO_SMTP_USER && env.ZOHO_SMTP_PASS && getInternalRecipients().length);
}

function getTransporter() {
  if (transporter) {
    return transporter;
  }

  transporter = nodemailer.createTransport({
    host: env.ZOHO_SMTP_HOST,
    port: env.ZOHO_SMTP_PORT,
    secure: env.ZOHO_SMTP_SECURE,
    auth: {
      user: env.ZOHO_SMTP_USER,
      pass: env.ZOHO_SMTP_PASS,
    },
  });

  return transporter;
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
    internalRecipients: getInternalRecipients().length,
    autoReplyEnabled: env.EMAIL_AUTO_REPLY_ENABLED,
    fromName: env.EMAIL_FROM_NAME || "",
    from: env.EMAIL_FROM || "",
    replyTo: env.EMAIL_REPLY_TO || "",
    host: env.ZOHO_SMTP_HOST,
    port: env.ZOHO_SMTP_PORT,
    secure: env.ZOHO_SMTP_SECURE,
    user: env.ZOHO_SMTP_USER || "",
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
      reason: "Configure EMAIL_FROM, EMAIL_INTERNAL_TO, ZOHO_SMTP_USER and ZOHO_SMTP_PASS",
    };
  }

  try {
    const info = await getTransporter().sendMail({
      from: formatMailboxAddress(env.EMAIL_FROM_NAME, env.EMAIL_FROM),
      to: getInternalRecipients(),
      replyTo: formatMailboxAddress(undefined, env.EMAIL_REPLY_TO || lead.email),
      subject: `${env.EMAIL_SUBJECT_PREFIX}: ${lead.fullName} | ${lead.companyName}`,
      text: buildLeadSummaryLines(lead).join("\n"),
      html: buildInternalLeadHtml(lead),
    });

    return {
      provider: EMAIL_PROVIDER,
      status: "sent",
      responseBody: {
        messageId: info.messageId,
        accepted: info.accepted,
        rejected: info.rejected,
      },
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

  if (!env.EMAIL_FROM || !env.ZOHO_SMTP_USER || !env.ZOHO_SMTP_PASS) {
    return {
      provider: EMAIL_PROVIDER,
      status: "skipped",
      reason: "Configure EMAIL_FROM, ZOHO_SMTP_USER and ZOHO_SMTP_PASS",
    };
  }

  try {
    const info = await getTransporter().sendMail({
      from: formatMailboxAddress(env.EMAIL_FROM_NAME, env.EMAIL_FROM),
      to: lead.email,
      replyTo: formatMailboxAddress(undefined, env.EMAIL_REPLY_TO || env.EMAIL_FROM),
      subject: "Recebemos sua solicitação de proposta",
      text: [
        `Olá, ${lead.fullName}.`,
        "",
        "Recebemos sua solicitação de proposta e vamos analisar o contexto enviado para retornar os próximos passos.",
        `Empresa informada: ${lead.companyName}`,
        `Modalidade: ${lead.serviceType}`,
      ].join("\n"),
      html: buildAutoReplyHtml(lead),
    });

    return {
      provider: EMAIL_PROVIDER,
      status: "sent",
      responseBody: {
        messageId: info.messageId,
        accepted: info.accepted,
        rejected: info.rejected,
      },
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

  if (!env.EMAIL_NOTIFICATIONS_ENABLED || !env.EMAIL_FROM || !env.ZOHO_SMTP_USER || !env.ZOHO_SMTP_PASS) {
    console.info(JSON.stringify({
      scope: "crm_email",
      event: "provider_send_skipped",
      attemptId,
      ...params.logContext,
      reason: "commercial_email_not_configured",
      enabled: env.EMAIL_NOTIFICATIONS_ENABLED,
      hasFrom: Boolean(env.EMAIL_FROM),
      hasSmtpUser: Boolean(env.ZOHO_SMTP_USER),
      hasSmtpPassword: Boolean(env.ZOHO_SMTP_PASS),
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
    host: env.ZOHO_SMTP_HOST,
    port: env.ZOHO_SMTP_PORT,
    secure: env.ZOHO_SMTP_SECURE,
  }));

  try {
    const info = await getTransporter().sendMail({
      from: formatMailboxAddress(env.EMAIL_FROM_NAME, env.EMAIL_FROM),
      to: params.to,
      replyTo: formatMailboxAddress(undefined, env.EMAIL_REPLY_TO || env.EMAIL_FROM),
      subject: params.subject,
      html: params.html,
      text: params.html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(),
    });

    console.info(JSON.stringify({
      scope: "crm_email",
      event: "provider_send_completed",
      attemptId,
      ...params.logContext,
      provider: EMAIL_PROVIDER,
      status: "sent",
      acceptedCount: info.accepted.length,
      rejectedCount: info.rejected.length,
      durationMs: Date.now() - startedAt,
    }));
    return { provider: EMAIL_PROVIDER, status: "sent" as const, messageId: info.messageId };
  } catch (error) {
    const smtpError = error as Error & {
      code?: string;
      command?: string;
      syscall?: string;
      address?: string;
      port?: number;
      responseCode?: number;
    };
    console.error(JSON.stringify({
      scope: "crm_email",
      event: "provider_send_failed",
      attemptId,
      ...params.logContext,
      provider: EMAIL_PROVIDER,
      host: env.ZOHO_SMTP_HOST,
      port: env.ZOHO_SMTP_PORT,
      secure: env.ZOHO_SMTP_SECURE,
      errorName: smtpError.name,
      errorCode: smtpError.code,
      errorCommand: smtpError.command,
      errorSyscall: smtpError.syscall,
      errorAddress: smtpError.address,
      errorPort: smtpError.port,
      smtpResponseCode: smtpError.responseCode,
      errorMessage: describeError(error),
      durationMs: Date.now() - startedAt,
    }));
    return { provider: EMAIL_PROVIDER, status: "failed" as const, errorMessage: describeError(error) };
  }
}
