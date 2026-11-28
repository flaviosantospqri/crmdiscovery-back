import { pool } from "../db/pool.js";

type ImportedContact = {
  companyName: string;
  email?: string;
  phone?: string;
  city?: string;
  segment?: string;
  source: string;
  jobTitle?: string;
  note?: string;
};

function normalize(value: string | undefined) {
  return (value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase("pt-BR");
}
function cityKey(value: string) {
  return normalize(value.split("/")[0]);
}

type IbgeMunicipality = { nome: string; microrregiao?: { mesorregiao?: { UF?: { sigla?: string } } } };
async function loadStatesByCity() {
  const response = await fetch("https://servicodados.ibge.gov.br/api/v1/localidades/municipios");
  if (!response.ok) throw Error("Não foi possível consultar localidades do IBGE.");
  const municipalities = await response.json() as IbgeMunicipality[];
  return new Map(municipalities.map((item) => [normalize(item.nome), item.microrregiao?.mesorregiao?.UF?.sigla || ""]));
}

async function main() {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  const contacts = JSON.parse(Buffer.concat(chunks).toString("utf8")) as ImportedContact[];
  const statesByCity = await loadStatesByCity();
  let created = 0;
  let updated = 0;

  for (const contact of contacts) {
    const companyName = contact.companyName.trim();
    const email = contact.email?.trim().toLocaleLowerCase() ?? "";
    const state = contact.city ? statesByCity.get(cityKey(contact.city)) ?? "" : "";
    if (!companyName) continue;

    const existing = await pool.query(
      `SELECT id FROM leads
       WHERE (NULLIF(LOWER(email), '') = NULLIF($1, '') AND $1 <> '')
          OR LOWER(company_name) = $2
       ORDER BY created_at ASC LIMIT 1`,
      [email, normalize(companyName)],
    );

    if (existing.rows[0]) {
      await pool.query(
        `UPDATE leads
         SET contact_status = 'contact_made',
             last_interaction_at = COALESCE(last_interaction_at, NOW()),
             phone = COALESCE(NULLIF(phone, ''), NULLIF($2, '')),
             city = COALESCE(NULLIF(city, ''), NULLIF($3, '')),
             state = COALESCE(NULLIF(state, ''), NULLIF($6, '')),
             job_title = COALESCE(NULLIF(job_title, ''), NULLIF($4, '')),
             service_type = CASE WHEN service_type = 'Prospecção ativa' THEN NULLIF($5, '') ELSE service_type END
         WHERE id = $1`,
        [existing.rows[0].id, contact.phone ?? "", contact.city ?? "", contact.jobTitle ?? "", contact.segment ?? "", state],
      );
      updated++;
      continue;
    }

    const priorCampaign = email
      ? await pool.query("SELECT 1 FROM email_campaign_recipients WHERE LOWER(email) = $1 LIMIT 1", [email])
      : { rows: [] };
    const contactStatus = priorCampaign.rows[0] ? "contact_made" : "not_contacted";
    const inserted = await pool.query(
      `INSERT INTO leads (
        full_name, company_name, email, phone, service_type, project_stage, budget_range,
        desired_timeline, project_goal, challenge_description, source, conversion_type,
        qualification_status, contact_status, temperature, job_title, city, state
      ) VALUES (
        'Contato a definir', $1, $2, NULLIF($3, ''), NULLIF($9, ''), 'Não informado',
        'Não informado', 'Não informado', 'Contato importado para prospecção', $4, $5,
        'Prospecção ativa', 'new', $6, 'cold', NULLIF($7, ''), NULLIF($8, ''), NULLIF($10, '')
      ) RETURNING id`,
      [companyName, email, contact.phone ?? "", contact.note ?? "", contact.source, contactStatus, contact.jobTitle ?? "", contact.city ?? "", contact.segment ?? "Prospecção ativa", state],
    );
    await pool.query(
      `INSERT INTO crm_interactions (lead_id, type, summary, content, owner_name)
       VALUES ($1, 'contact_imported', 'Contato importado para prospecção', $2, 'Importação')`,
      [inserted.rows[0].id, contact.source],
    );
    created++;
  }

  console.log(JSON.stringify({ received: contacts.length, created, updated }));
}

main().finally(() => pool.end());
