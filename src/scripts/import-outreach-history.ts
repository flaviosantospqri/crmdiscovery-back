import { readFile } from "node:fs/promises";
import path from "node:path";
import { pool } from "../db/pool.js";
import { outreachTemplateBuilders } from "../templates/outreach-templates.js";

type Recipient = { email: string; companyName: string; contactName?: string };

function parseCsv(content: string) {
  const lines = content.trim().split(/\r?\n/);
  const headers = lines.shift()!.split(",");
  return lines.map((line) => {
    const values = [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((match) =>
      (match[1] ?? match[2] ?? "").replaceAll('""', '"'),
    );
    return Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""]));
  });
}

async function saveTemplate(key: keyof typeof outreachTemplateBuilders, name: string, category: string) {
  const template = outreachTemplateBuilders[key]({
    recipientName: "{{nome}}",
    recipientOrganization: "{{empresa}}",
  });
  const subject = template.subject.replaceAll("{{nome}}", "{{nome}}").replaceAll("{{empresa}}", "{{empresa}}");
  const existing = await pool.query("SELECT id FROM email_templates WHERE name = $1 LIMIT 1", [name]);
  if (existing.rows[0]) return existing.rows[0].id as string;
  const inserted = await pool.query(
    `INSERT INTO email_templates (name, subject, category, content_html, created_by)
     VALUES ($1, $2, $3, $4, 'Importação histórica') RETURNING id`,
    [name, subject, category, template.html],
  );
  return inserted.rows[0].id as string;
}

async function importCampaign(params: {
  subject: string;
  templateId: string;
  contentHtml: string;
  sentAt: string;
  recipients: Recipient[];
}) {
  const alreadyImported = await pool.query(
    "SELECT id FROM email_campaigns WHERE subject = $1 AND sent_at = $2 LIMIT 1",
    [params.subject, params.sentAt],
  );
  if (alreadyImported.rows[0]) return;
  const campaign = await pool.query(
    `INSERT INTO email_campaigns (template_id, subject, content_html, sender_name, status, recipient_count, failure_count, created_at, sent_at)
     VALUES ($1, $2, $3, 'Flávio Santos', 'sent', $4, 0, $5, $5) RETURNING id`,
    [params.templateId, params.subject, params.contentHtml, params.recipients.length, params.sentAt],
  );
  for (const recipient of params.recipients) {
    await pool.query(
      `INSERT INTO email_campaign_recipients (campaign_id, email, company_name, contact_name, status, sent_at)
       VALUES ($1, $2, $3, $4, 'sent', $5)`,
      [campaign.rows[0].id, recipient.email, recipient.companyName, recipient.contactName ?? null, params.sentAt],
    );
  }
}

async function main() {
  const outreachDir = path.resolve(process.cwd(), "outreach");
  const [initialCsv, businessJson] = await Promise.all([
    readFile(path.join(outreachDir, "lote-inicial-4-contatos.csv"), "utf8"),
    readFile(path.join(outreachDir, "empresas-locais-2026-09-09.json"), "utf8"),
  ]);
  const initialRecipients = parseCsv(initialCsv);
  const businessRecipients = JSON.parse(businessJson) as Array<{ email: string; recipientOrganization: string }>;

  const templateIds = {
    faculdades: await saveTemplate("faculdades", "Prospecção - instituições de ensino", "Prospecção"),
    residuos: await saveTemplate("residuos", "Prospecção - resíduos", "Prospecção"),
    condominios: await saveTemplate("condominios", "Prospecção - gestão condominial", "Prospecção"),
    instituicoes_cold: await saveTemplate("instituicoes_cold", "Prospecção - instituições de ensino (texto)", "Prospecção"),
    empresas_cold: await saveTemplate("empresas_cold", "Prospecção - empresas locais", "Prospecção"),
  };

  const education = outreachTemplateBuilders.instituicoes_cold({ recipientOrganization: "{{empresa}}" });
  const residues = outreachTemplateBuilders.residuos({ recipientOrganization: "{{empresa}}" });
  const business = outreachTemplateBuilders.empresas_cold({ recipientOrganization: "{{empresa}}" });
  await importCampaign({
    subject: education.subject,
    templateId: templateIds.instituicoes_cold,
    contentHtml: education.html,
    sentAt: "2026-08-27T15:00:00-03:00",
    recipients: initialRecipients.filter((item) => item.template_key === "instituicoes_cold").map((item) => ({ email: item.email, companyName: item.empresa })),
  });
  await importCampaign({
    subject: residues.subject,
    templateId: templateIds.residuos,
    contentHtml: residues.html,
    sentAt: "2026-08-27T15:00:00-03:00",
    recipients: initialRecipients.filter((item) => item.template_key === "residuos").map((item) => ({ email: item.email, companyName: item.empresa })),
  });
  await importCampaign({
    subject: "Uma ideia para empresas locais",
    templateId: templateIds.empresas_cold,
    contentHtml: business.html,
    sentAt: "2026-09-09T15:00:00-03:00",
    recipients: businessRecipients.map((item) => ({ email: item.email, companyName: item.recipientOrganization })),
  });
  console.log("Templates e histórico verificável importados.");
}

main().finally(() => pool.end());
