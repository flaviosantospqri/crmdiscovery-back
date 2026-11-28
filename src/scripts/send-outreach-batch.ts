import { readFile } from "node:fs/promises";
import nodemailer from "nodemailer";
import { env } from "../config/env.js";
import {
  outreachTemplateBuilders,
  type OutreachTemplateKey,
} from "../templates/outreach-templates.js";

type RecipientInput = {
  email: string;
  recipientName?: string;
  recipientOrganization?: string;
  customHook?: string;
  name?: string;
  organization?: string;
};

function normalizeRecipient(recipient: RecipientInput) {
  return {
    email: recipient.email.trim(),
    recipientName: recipient.recipientName?.trim() || recipient.name?.trim(),
    recipientOrganization:
      recipient.recipientOrganization?.trim() || recipient.organization?.trim(),
    customHook: recipient.customHook?.trim(),
  };
}

async function loadRecipients(filePath: string) {
  const raw = await readFile(filePath, "utf8");
  const parsed = JSON.parse(raw) as RecipientInput[];

  if (!Array.isArray(parsed)) {
    throw new Error("Recipients file must be a JSON array.");
  }

  return parsed.map(normalizeRecipient);
}

async function main() {
  const templateKey = process.argv[2] as OutreachTemplateKey | undefined;
  const recipientsFilePath = process.argv[3];

  if (!templateKey || !(templateKey in outreachTemplateBuilders)) {
    throw new Error(
      "Provide a valid template key as the first argument: residuos, faculdades, condominios, instituicoes_cold or empresas_cold.",
    );
  }

  if (!recipientsFilePath) {
    throw new Error("Provide the recipients JSON path as the second argument.");
  }

  if (!env.ZOHO_SMTP_USER || !env.ZOHO_SMTP_PASS || !env.EMAIL_FROM) {
    throw new Error("Configure EMAIL_FROM, ZOHO_SMTP_USER and ZOHO_SMTP_PASS in the environment.");
  }

  const recipients = await loadRecipients(recipientsFilePath);

  const transporter = nodemailer.createTransport({
    host: env.ZOHO_SMTP_HOST,
    port: env.ZOHO_SMTP_PORT,
    secure: env.ZOHO_SMTP_SECURE,
    auth: {
      user: env.ZOHO_SMTP_USER,
      pass: env.ZOHO_SMTP_PASS,
    },
  });

  const results: Array<{
    email: string;
    recipientName?: string;
    recipientOrganization?: string;
    customHook?: string;
    status: "sent" | "failed";
    messageId?: string;
    error?: string;
  }> = [];

  for (const recipient of recipients) {
    if (!recipient.email) {
      results.push({
        status: "failed",
        email: "",
        recipientName: recipient.recipientName,
        recipientOrganization: recipient.recipientOrganization,
        customHook: recipient.customHook,
        error: "Missing recipient email.",
      });
      continue;
    }

    try {
      const template = outreachTemplateBuilders[templateKey]({
        recipientName: recipient.recipientName,
        recipientOrganization: recipient.recipientOrganization,
        customHook: recipient.customHook,
      });

      const info = await transporter.sendMail({
        from: env.EMAIL_FROM_NAME
          ? `"${env.EMAIL_FROM_NAME.replaceAll('"', '\\"')}" <${env.EMAIL_FROM}>`
          : env.EMAIL_FROM,
        to: recipient.email,
        replyTo: env.EMAIL_REPLY_TO || env.EMAIL_FROM,
        subject: template.subject,
        text: template.text,
        html: template.html,
      });

      results.push({
        status: "sent",
        email: recipient.email,
        recipientName: recipient.recipientName,
        recipientOrganization: recipient.recipientOrganization,
        messageId: info.messageId,
      });
    } catch (error) {
      results.push({
        status: "failed",
        email: recipient.email,
        recipientName: recipient.recipientName,
        recipientOrganization: recipient.recipientOrganization,
        error: error instanceof Error ? error.message : "Unknown error",
      });
    }
  }

  console.log(
    JSON.stringify(
      {
        templateKey,
        sentAt: new Date().toISOString(),
        total: results.length,
        sent: results.filter((item) => item.status === "sent").length,
        failed: results.filter((item) => item.status === "failed").length,
        results,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
