CREATE TABLE IF NOT EXISTS financial_control_actions (
  id TEXT PRIMARY KEY,
  action_kind TEXT NOT NULL,
  rule_key TEXT NOT NULL,
  target_entity_type TEXT NOT NULL,
  target_entity_id TEXT NOT NULL,
  target_ref_type TEXT NULL,
  target_reference_id TEXT NULL,
  status TEXT NOT NULL,
  note TEXT NULL,
  metadata_json TEXT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_financial_control_actions_kind_created
  ON financial_control_actions(action_kind, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_financial_control_actions_target
  ON financial_control_actions(target_entity_type, target_entity_id, created_at DESC);
