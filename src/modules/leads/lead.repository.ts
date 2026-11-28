import { pool } from "../../db/pool.js";
import type { CreateLeadInput } from "./lead.schema.js";

export type LeadRecord = {
  id: string;
  fullName: string;
  companyName: string;
  email: string;
  phone: string;
  projectName: string;
  serviceType: string;
  projectStage: string;
  budgetRange: string;
  desiredTimeline: string;
  priorities: string[];
  projectGoal: string;
  challengeDescription: string;
  estimatedUsers: string;
  integrations: string;
  currentSystemDetails: string;
  mvpPriorities: string;
  source: string;
  conversionType: string;
  landingUrl: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmTerm: string;
  utmContent: string;
  gclid: string;
  referrer: string;
  status: string;
  createdAt: string;
};

export type LeadStatus = "new" | "contacting" | "qualified" | "proposal_sent" | "won" | "lost";

export async function insertLead(input: CreateLeadInput): Promise<LeadRecord> {
  const query = `
    INSERT INTO leads (
      full_name,
      company_name,
      email,
      phone,
      project_name,
      service_type,
      project_stage,
      budget_range,
      desired_timeline,
      priorities,
      project_goal,
      challenge_description,
      estimated_users,
      integrations,
      current_system_details,
      mvp_priorities,
      source,
      conversion_type,
      landing_url,
      utm_source,
      utm_medium,
      utm_campaign,
      utm_term,
      utm_content,
      gclid,
      referrer
    )
    VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26
    )
    RETURNING
      id,
      full_name,
      company_name,
      email,
      COALESCE(phone, '') AS phone,
      COALESCE(project_name, '') AS project_name,
      service_type,
      project_stage,
      budget_range,
      desired_timeline,
      priorities,
      project_goal,
      challenge_description,
      COALESCE(estimated_users, '') AS estimated_users,
      COALESCE(integrations, '') AS integrations,
      COALESCE(current_system_details, '') AS current_system_details,
      COALESCE(mvp_priorities, '') AS mvp_priorities,
      source,
      conversion_type,
      COALESCE(landing_url, '') AS landing_url,
      COALESCE(utm_source, '') AS utm_source,
      COALESCE(utm_medium, '') AS utm_medium,
      COALESCE(utm_campaign, '') AS utm_campaign,
      COALESCE(utm_term, '') AS utm_term,
      COALESCE(utm_content, '') AS utm_content,
      COALESCE(gclid, '') AS gclid,
      COALESCE(referrer, '') AS referrer,
      status,
      created_at
  `;

  const values = [
    input.fullName,
    input.companyName,
    input.email,
    input.phone || null,
    input.projectName || null,
    input.serviceType,
    input.projectStage,
    input.budgetRange,
    input.desiredTimeline,
    input.priorities,
    input.projectGoal,
    input.challengeDescription,
    input.estimatedUsers || null,
    input.integrations || null,
    input.currentSystemDetails || null,
    input.mvpPriorities || null,
    input.source,
    input.conversionType,
    input.landingUrl || null,
    input.utmSource || null,
    input.utmMedium || null,
    input.utmCampaign || null,
    input.utmTerm || null,
    input.utmContent || null,
    input.gclid || null,
    input.referrer || null,
  ];

  const { rows } = await pool.query(query, values);
  const row = rows[0];

  return {
    id: row.id,
    fullName: row.full_name,
    companyName: row.company_name,
    email: row.email,
    phone: row.phone,
    projectName: row.project_name,
    serviceType: row.service_type,
    projectStage: row.project_stage,
    budgetRange: row.budget_range,
    desiredTimeline: row.desired_timeline,
    priorities: row.priorities,
    projectGoal: row.project_goal,
    challengeDescription: row.challenge_description,
    estimatedUsers: row.estimated_users,
    integrations: row.integrations,
    currentSystemDetails: row.current_system_details,
    mvpPriorities: row.mvp_priorities,
    source: row.source,
    conversionType: row.conversion_type,
    landingUrl: row.landing_url,
    utmSource: row.utm_source,
    utmMedium: row.utm_medium,
    utmCampaign: row.utm_campaign,
    utmTerm: row.utm_term,
    utmContent: row.utm_content,
    gclid: row.gclid,
    referrer: row.referrer,
    status: row.status,
    createdAt: row.created_at.toISOString(),
  };
}

function mapLeadRow(row: Record<string, unknown>): LeadRecord {
  return {
    id: row.id as string,
    fullName: row.full_name as string,
    companyName: row.company_name as string,
    email: row.email as string,
    phone: row.phone as string,
    projectName: row.project_name as string,
    serviceType: row.service_type as string,
    projectStage: row.project_stage as string,
    budgetRange: row.budget_range as string,
    desiredTimeline: row.desired_timeline as string,
    priorities: row.priorities as string[],
    projectGoal: row.project_goal as string,
    challengeDescription: row.challenge_description as string,
    estimatedUsers: row.estimated_users as string,
    integrations: row.integrations as string,
    currentSystemDetails: row.current_system_details as string,
    mvpPriorities: row.mvp_priorities as string,
    source: row.source as string,
    conversionType: row.conversion_type as string,
    landingUrl: row.landing_url as string,
    utmSource: row.utm_source as string,
    utmMedium: row.utm_medium as string,
    utmCampaign: row.utm_campaign as string,
    utmTerm: row.utm_term as string,
    utmContent: row.utm_content as string,
    gclid: row.gclid as string,
    referrer: row.referrer as string,
    status: row.status as string,
    createdAt: (row.created_at as Date).toISOString(),
  };
}

export async function listLeads(params?: {
  status?: LeadStatus;
  limit?: number;
}): Promise<LeadRecord[]> {
  const values: Array<string | number> = [];
  const whereClauses: string[] = [];

  if (params?.status) {
    values.push(params.status);
    whereClauses.push(`status = $${values.length}`);
  }

  const limit = Math.min(Math.max(params?.limit ?? 100, 1), 250);
  values.push(limit);

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";
  const limitPlaceholder = `$${values.length}`;

  const { rows } = await pool.query(
    `
      SELECT
        id,
        full_name,
        company_name,
        email,
        COALESCE(phone, '') AS phone,
        COALESCE(project_name, '') AS project_name,
        service_type,
        project_stage,
        budget_range,
        desired_timeline,
        priorities,
        project_goal,
        challenge_description,
        COALESCE(estimated_users, '') AS estimated_users,
        COALESCE(integrations, '') AS integrations,
        COALESCE(current_system_details, '') AS current_system_details,
        COALESCE(mvp_priorities, '') AS mvp_priorities,
        source,
        conversion_type,
        COALESCE(landing_url, '') AS landing_url,
        COALESCE(utm_source, '') AS utm_source,
        COALESCE(utm_medium, '') AS utm_medium,
        COALESCE(utm_campaign, '') AS utm_campaign,
        COALESCE(utm_term, '') AS utm_term,
        COALESCE(utm_content, '') AS utm_content,
        COALESCE(gclid, '') AS gclid,
        COALESCE(referrer, '') AS referrer,
        status,
        created_at
      FROM leads
      ${whereSql}
      ORDER BY created_at DESC
      LIMIT ${limitPlaceholder}
    `,
    values,
  );

  return rows.map((row) => mapLeadRow(row));
}

export async function getLeadCountsByStatus(): Promise<Record<string, number>> {
  const { rows } = await pool.query<{
    status: string;
    total: string;
  }>(`
    SELECT status, COUNT(*)::text AS total
    FROM leads
    GROUP BY status
  `);

  return rows.reduce<Record<string, number>>((accumulator, row) => {
    accumulator[row.status] = Number(row.total);
    return accumulator;
  }, {});
}

export async function updateLeadStatus(params: {
  leadId: string;
  status: LeadStatus;
}): Promise<LeadRecord | null> {
  const { rows } = await pool.query(
    `
      UPDATE leads
      SET status = $2
      WHERE id = $1
      RETURNING
        id,
        full_name,
        company_name,
        email,
        COALESCE(phone, '') AS phone,
        COALESCE(project_name, '') AS project_name,
        service_type,
        project_stage,
        budget_range,
        desired_timeline,
        priorities,
        project_goal,
        challenge_description,
        COALESCE(estimated_users, '') AS estimated_users,
        COALESCE(integrations, '') AS integrations,
        COALESCE(current_system_details, '') AS current_system_details,
        COALESCE(mvp_priorities, '') AS mvp_priorities,
        source,
        conversion_type,
        COALESCE(landing_url, '') AS landing_url,
        COALESCE(utm_source, '') AS utm_source,
        COALESCE(utm_medium, '') AS utm_medium,
        COALESCE(utm_campaign, '') AS utm_campaign,
        COALESCE(utm_term, '') AS utm_term,
        COALESCE(utm_content, '') AS utm_content,
        COALESCE(gclid, '') AS gclid,
        COALESCE(referrer, '') AS referrer,
        status,
        created_at
    `,
    [params.leadId, params.status],
  );

  if (rows.length === 0) {
    return null;
  }

  return mapLeadRow(rows[0]);
}

export async function insertLeadNotificationLog(params: {
  leadId: string;
  channel: string;
  provider: string;
  status: string;
  responseBody?: unknown;
  errorMessage?: string;
}) {
  await pool.query(
    `
      INSERT INTO lead_notifications (
        lead_id,
        channel,
        provider,
        status,
        response_body,
        error_message
      )
      VALUES ($1, $2, $3, $4, $5, $6)
    `,
    [
      params.leadId,
      params.channel,
      params.provider,
      params.status,
      params.responseBody ? JSON.stringify(params.responseBody) : null,
      params.errorMessage ?? null,
    ],
  );
}
