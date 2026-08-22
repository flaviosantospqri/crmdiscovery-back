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
  status: string;
  createdAt: string;
};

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
      source
    )
    VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17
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
    status: row.status,
    createdAt: row.created_at.toISOString(),
  };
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
