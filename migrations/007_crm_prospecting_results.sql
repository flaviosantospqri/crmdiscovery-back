CREATE TABLE IF NOT EXISTS crm_prospecting_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  segment TEXT NOT NULL,
  segment_key TEXT NOT NULL,
  company_key TEXT NOT NULL,
  cnpj TEXT,
  company_name TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  payload JSONB NOT NULL,
  qualification JSONB,
  added_lead_id UUID REFERENCES leads(id) ON DELETE SET NULL,
  added_destination TEXT CHECK (added_destination IN ('leads','pipeline','companies')),
  added_at TIMESTAMPTZ,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (segment_key, company_key)
);

CREATE INDEX IF NOT EXISTS crm_prospecting_results_segment_idx
  ON crm_prospecting_results (segment_key, last_seen_at DESC);
