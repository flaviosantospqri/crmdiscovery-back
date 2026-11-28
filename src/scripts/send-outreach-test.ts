import nodemailer from "nodemailer";
import { env } from "../config/env.js";
import {
  outreachTemplateBuilders,
  type OutreachTemplateKey,
} from "../templates/outreach-templates.js";

async function main() {
  const templateKey = process.argv[2] as OutreachTemplateKey | undefined;
  const recipientEmail = process.argv[3];
  const recipientName = process.argv[4];
  const recipientOrganization = process.argv[5];

  if (!templateKey || !(templateKey in outreachTemplateBuilders)) {
    throw new Error(
      "Provide a valid template key as the first argument: residuos, faculdades, condominios or instituicoes_cold.",
    );
  }

  if (!recipientEmail) {
    throw new Error("Provide the recipient email as the second argument.");
  }

  if (!env.ZOHO_SMTP_USER || !env.ZOHO_SMTP_PASS || !env.EMAIL_FROM) {
    throw new Error("Configure EMAIL_FROM, ZOHO_SMTP_USER and ZOHO_SMTP_PASS in the environment.");
  }

  const transporter = nodemailer.createTransport({
    host: env.ZOHO_SMTP_HOST,
    port: env.ZOHO_SMTP_PORT,
    secure: env.ZOHO_SMTP_SECURE,
    auth: {
      user: env.ZOHO_SMTP_USER,
      pass: env.ZOHO_SMTP_PASS,
    },
  });

  const template = outreachTemplateBuilders[templateKey]({
    recipientName,
    recipientOrganization,
  });

  const info = await transporter.sendMail({
    from: env.EMAIL_FROM_NAME
      ? `"${env.EMAIL_FROM_NAME.replaceAll('"', '\\"')}" <${env.EMAIL_FROM}>`
      : env.EMAIL_FROM,
    to: recipientEmail,
    replyTo: env.EMAIL_REPLY_TO || env.EMAIL_FROM,
    subject: template.subject,
    text: template.text,
    html: template.html,
  });

  console.log(
    JSON.stringify({
      templateKey,
      messageId: info.messageId,
      accepted: info.accepted,
      rejected: info.rejected,
      recipientEmail,
      sentAt: new Date().toISOString(),
    }),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
