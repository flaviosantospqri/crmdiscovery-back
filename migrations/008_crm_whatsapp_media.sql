ALTER TABLE crm_whatsapp_messages
  ADD COLUMN IF NOT EXISTS media_id TEXT,
  ADD COLUMN IF NOT EXISTS media_type TEXT,
  ADD COLUMN IF NOT EXISTS media_mime_type TEXT,
  ADD COLUMN IF NOT EXISTS media_filename TEXT;

CREATE INDEX IF NOT EXISTS crm_whatsapp_messages_media_idx
  ON crm_whatsapp_messages (media_id)
  WHERE media_id IS NOT NULL;
