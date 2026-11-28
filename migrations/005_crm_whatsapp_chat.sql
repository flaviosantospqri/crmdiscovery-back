CREATE TABLE IF NOT EXISTS crm_whatsapp_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  remote_jid TEXT NOT NULL,
  provider_message_id TEXT,
  lead_id UUID REFERENCES leads(id) ON DELETE SET NULL,
  contact_name TEXT,
  direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('sending', 'sent', 'delivered', 'read', 'failed', 'received')),
  error_message TEXT,
  owner_name TEXT,
  message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS crm_whatsapp_messages_provider_idx
  ON crm_whatsapp_messages (remote_jid, provider_message_id)
  WHERE provider_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS crm_whatsapp_messages_thread_idx
  ON crm_whatsapp_messages (remote_jid, message_at DESC);
CREATE INDEX IF NOT EXISTS crm_whatsapp_messages_unread_idx
  ON crm_whatsapp_messages (remote_jid, message_at DESC)
  WHERE direction = 'inbound' AND read_at IS NULL;

-- Preserve WhatsApp messages already recorded in the CRM timeline.
WITH legacy_whatsapp AS (
  SELECT i.id,i.lead_id,i.content,i.summary,i.owner_name,i.created_at,
    REGEXP_REPLACE(COALESCE(NULLIF(l.phone,''),l.telephone,''), '[^0-9]', '', 'g') AS phone_digits
  FROM crm_interactions i
  JOIN leads l ON l.id=i.lead_id
  WHERE i.type='whatsapp_sent' AND NULLIF(BTRIM(i.content),'') IS NOT NULL
)
INSERT INTO crm_whatsapp_messages
  (remote_jid,provider_message_id,lead_id,direction,content,status,owner_name,message_at,read_at)
SELECT
  (CASE WHEN LENGTH(phone_digits) IN (10,11) THEN '55' || phone_digits ELSE phone_digits END) || '@s.whatsapp.net',
  'legacy:' || id::text,
  lead_id,
  'outbound',
  content,
  CASE WHEN summary ILIKE 'Tentativa%' OR summary ILIKE 'Falha%' THEN 'failed' ELSE 'sent' END,
  owner_name,
  created_at,
  created_at
FROM legacy_whatsapp
WHERE LENGTH(phone_digits) BETWEEN 10 AND 15
ON CONFLICT DO NOTHING;
