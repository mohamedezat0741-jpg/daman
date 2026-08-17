ALTER TABLE whatsapp_queue ADD COLUMN attachment_path TEXT;
ALTER TABLE whatsapp_queue ADD COLUMN attachment_caption TEXT;
CREATE INDEX IF NOT EXISTS idx_whatsapp_queue_attachment_path ON whatsapp_queue(attachment_path) WHERE attachment_path IS NOT NULL;
