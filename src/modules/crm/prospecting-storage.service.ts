import { pool } from "../../db/pool.js";

type ProspectOpportunity = Record<string, unknown> & {
  companyName: string;
  segment?: string;
  city?: string;
  state?: string;
  cnpj?: string;
};

function normalizeKey(value: string) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLocaleLowerCase("pt-BR").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function normalizeProspectingSegment(value: string) {
  return normalizeKey(value);
}

function companyKey(opportunity: ProspectOpportunity) {
  const cnpj = String(opportunity.cnpj || "").replace(/\D/g, "");
  if (cnpj) return `cnpj:${cnpj}`;
  return `name:${normalizeKey(opportunity.companyName)}|${normalizeKey(String(opportunity.city || ""))}|${normalizeKey(String(opportunity.state || ""))}`;
}

function mapResult(row: Record<string, any>) {
  const payload = row.payload as Record<string, unknown>;
  return {
    ...payload,
    id: row.id,
    prospectResultId: row.id,
    companyName: row.company_name,
    segment: row.segment,
    city: row.city,
    state: row.state,
    cnpj: row.cnpj || payload.cnpj || "",
    qualification: row.qualification,
    addedLeadId: row.added_lead_id,
    addedDestination: row.added_destination,
    addedAt: row.added_at ? (row.added_at as Date).toISOString() : null,
    firstSeenAt: (row.first_seen_at as Date).toISOString(),
    lastSeenAt: (row.last_seen_at as Date).toISOString(),
  };
}

export async function storeProspectingResults(segment: string, opportunities: ProspectOpportunity[]) {
  const segmentKey = normalizeProspectingSegment(segment);
  for (const opportunity of opportunities) {
    if (!opportunity.companyName?.trim()) continue;
    const itemSegment = String(opportunity.segment || segment).trim() || segment;
    const key = companyKey(opportunity);
    await pool.query(
      `INSERT INTO crm_prospecting_results
        (segment,segment_key,company_key,cnpj,company_name,city,state,payload)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)
       ON CONFLICT (segment_key,company_key) DO UPDATE SET
         segment=EXCLUDED.segment,
         cnpj=COALESCE(EXCLUDED.cnpj,crm_prospecting_results.cnpj),
         company_name=EXCLUDED.company_name,
         city=EXCLUDED.city,
         state=EXCLUDED.state,
         payload=EXCLUDED.payload,
         last_seen_at=NOW(),
         updated_at=NOW()`,
      [itemSegment, segmentKey, key, String(opportunity.cnpj || "").replace(/\D/g, "") || null, opportunity.companyName.trim(), String(opportunity.city || ""), String(opportunity.state || ""), JSON.stringify(opportunity)],
    );
  }
}

export async function listProspectingCollections() {
  const { rows } = await pool.query(
    `SELECT segment_key,MAX(segment) AS segment,COUNT(*)::int AS result_count,MAX(last_seen_at) AS last_searched_at
     FROM crm_prospecting_results GROUP BY segment_key ORDER BY MAX(last_seen_at) DESC,MAX(segment)`,
  );
  return rows.map((row) => ({
    segmentKey: row.segment_key as string,
    segment: row.segment as string,
    resultCount: Number(row.result_count),
    lastSearchedAt: (row.last_searched_at as Date).toISOString(),
  }));
}

export async function listProspectingResults(segmentKey: string) {
  const normalized = normalizeProspectingSegment(segmentKey);
  const { rows } = await pool.query(
    `SELECT id,segment,cnpj,company_name,city,state,payload,qualification,added_lead_id,added_destination,added_at,first_seen_at,last_seen_at
     FROM crm_prospecting_results WHERE segment_key=$1 ORDER BY last_seen_at DESC,company_name ASC`,
    [normalized],
  );
  return rows.map(mapResult);
}

export async function saveProspectingQualification(resultId: string, segment: string, qualification: unknown) {
  const { rowCount } = await pool.query(
    `UPDATE crm_prospecting_results SET qualification=$1::jsonb,updated_at=NOW()
     WHERE id=$2 AND segment_key=$3`,
    [JSON.stringify(qualification), resultId, normalizeProspectingSegment(segment)],
  );
  return Boolean(rowCount);
}

export async function markProspectingResultAdded(resultId: string, leadId: string, destination: "leads" | "pipeline" | "companies") {
  const { rowCount } = await pool.query(
    `UPDATE crm_prospecting_results SET added_lead_id=$1,added_destination=$2,added_at=NOW(),updated_at=NOW()
     WHERE id=$3`,
    [leadId, destination, resultId],
  );
  return Boolean(rowCount);
}
