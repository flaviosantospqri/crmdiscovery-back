import {
  getLeadCountsByStatus,
  listLeads,
  updateLeadStatus,
  type LeadStatus,
} from "../leads/lead.repository.js";

const LEAD_STATUS_ORDER: LeadStatus[] = [
  "new",
  "contacting",
  "qualified",
  "proposal_sent",
  "won",
  "lost",
];

export async function getAdminLeadDashboard(params?: {
  status?: LeadStatus;
  limit?: number;
}) {
  const [leads, counts] = await Promise.all([
    listLeads({
      status: params?.status,
      limit: params?.limit,
    }),
    getLeadCountsByStatus(),
  ]);

  const statusCounts = LEAD_STATUS_ORDER.reduce<Record<string, number>>((accumulator, status) => {
    accumulator[status] = counts[status] ?? 0;
    return accumulator;
  }, {});

  return {
    leads,
    summary: {
      total: Object.values(statusCounts).reduce((total, value) => total + value, 0),
      statusCounts,
    },
  };
}

export async function changeLeadStatus(params: {
  leadId: string;
  status: LeadStatus;
}) {
  return updateLeadStatus(params);
}
