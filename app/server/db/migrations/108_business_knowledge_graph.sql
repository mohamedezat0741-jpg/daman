CREATE TABLE IF NOT EXISTS business_graph_entities (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  module TEXT NOT NULL,
  risk_level TEXT NULL,
  score REAL NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(entity_type, entity_id)
);

CREATE INDEX IF NOT EXISTS idx_business_graph_entities_type_module
  ON business_graph_entities(entity_type, module, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_business_graph_entities_risk_score
  ON business_graph_entities(risk_level, score DESC);

CREATE TABLE IF NOT EXISTS business_graph_relationships (
  id TEXT PRIMARY KEY,
  source_entity_graph_id TEXT NOT NULL,
  target_entity_graph_id TEXT NOT NULL,
  relationship_type TEXT NOT NULL,
  strength_score REAL NOT NULL DEFAULT 0,
  confidence_score REAL NOT NULL DEFAULT 0,
  explanation TEXT NOT NULL,
  evidence_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (source_entity_graph_id) REFERENCES business_graph_entities(id) ON DELETE CASCADE,
  FOREIGN KEY (target_entity_graph_id) REFERENCES business_graph_entities(id) ON DELETE CASCADE,
  UNIQUE(source_entity_graph_id, target_entity_graph_id, relationship_type)
);

CREATE INDEX IF NOT EXISTS idx_business_graph_relationships_source
  ON business_graph_relationships(source_entity_graph_id, relationship_type, strength_score DESC);

CREATE INDEX IF NOT EXISTS idx_business_graph_relationships_target
  ON business_graph_relationships(target_entity_graph_id, relationship_type, strength_score DESC);

CREATE INDEX IF NOT EXISTS idx_business_graph_relationships_type_strength
  ON business_graph_relationships(relationship_type, strength_score DESC);

CREATE TABLE IF NOT EXISTS business_graph_snapshots (
  id TEXT PRIMARY KEY,
  snapshot_type TEXT NOT NULL,
  summary_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_graph_snapshots_type_created
  ON business_graph_snapshots(snapshot_type, created_at DESC);

CREATE TABLE IF NOT EXISTS business_graph_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_graph_events_type_created
  ON business_graph_events(event_type, created_at DESC);
