import nodemailer from "nodemailer";
import { env } from "../config/env.js";
import { buildWasteOutreachEmail } from "../templates/waste-outreach-email.js";

async function main() {
  const recipientEmail = process.argv[2];
  const recipientName = process.argv[3];

  if (!recipientEmail) {
    throw new Error("Provide the recipient email as the first argument.");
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

  const template = buildWasteOutreachEmail({
    recipientName,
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
