CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  company_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  project_name TEXT,
  service_type TEXT NOT NULL,
  project_stage TEXT NOT NULL,
  budget_range TEXT NOT NULL,
  desired_timeline TEXT NOT NULL,
  priorities TEXT[] NOT NULL DEFAULT '{}',
  project_goal TEXT NOT NULL,
  challenge_description TEXT NOT NULL,
  estimated_users TEXT,
  integrations TEXT,
  current_system_details TEXT,
  mvp_priorities TEXT,
  source TEXT NOT NULL DEFAULT 'landing-page',
  status TEXT NOT NULL DEFAULT 'new',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS leads_created_at_idx ON leads (created_at DESC);
CREATE INDEX IF NOT EXISTS leads_status_idx ON leads (status);
CREATE INDEX IF NOT EXISTS leads_email_idx ON leads (email);

ALTER TABLE leads ADD COLUMN IF NOT EXISTS conversion_type TEXT NOT NULL DEFAULT 'Solicitação de orçamento';
ALTER TABLE leads ADD COLUMN IF NOT EXISTS landing_url TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS utm_source TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS utm_medium TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS utm_campaign TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS utm_term TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS utm_content TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS referrer TEXT;

CREATE INDEX IF NOT EXISTS leads_conversion_type_idx ON leads (conversion_type);

CREATE TABLE IF NOT EXISTS lead_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  provider TEXT NOT NULL,
  status TEXT NOT NULL,
  response_body JSONB,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS lead_notifications_lead_id_idx ON lead_notifications (lead_id);
