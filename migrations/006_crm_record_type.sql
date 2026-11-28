ALTER TABLE leads ADD COLUMN IF NOT EXISTS crm_record_type TEXT;

-- Classify legacy records once; rerunning migrations leaves explicitly typed rows untouched.
UPDATE leads
SET crm_record_type = CASE
  WHEN pipeline_stage IS NOT NULL THEN 'lead'
  WHEN conversion_type ILIKE 'Prospecção ativa'
    OR source ILIKE '%prospec%'
    OR source ILIKE '%planilha%'
  THEN 'company_target'
  ELSE 'lead'
END
WHERE crm_record_type IS NULL;

ALTER TABLE leads ALTER COLUMN crm_record_type SET DEFAULT 'lead';
ALTER TABLE leads ALTER COLUMN crm_record_type SET NOT NULL;

CREATE INDEX IF NOT EXISTS leads_crm_record_type_idx
  ON leads (crm_record_type, created_at DESC)
  WHERE archived_at IS NULL;
