CREATE TABLE IF NOT EXISTS document_output_logs (
  id TEXT PRIMARY KEY,
  doc_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  output_kind TEXT NOT NULL,
  actor_user_id TEXT,
  file_name TEXT,
  file_path TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_document_output_logs_doc ON document_output_logs (doc_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_document_output_logs_actor ON document_output_logs (actor_user_id, created_at DESC);
