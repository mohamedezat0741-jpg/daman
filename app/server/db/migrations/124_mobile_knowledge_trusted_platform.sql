-- 124: MKI-16A Trusted Device Knowledge Platform foundation.
-- ADDITIVE ONLY: eight new mk_* tables + indexes + integrity triggers. No existing table is altered.
-- Invariants enforced AT THE SCHEMA LEVEL (code re-enforces them defensively):
--   * evidence gate is BIDIRECTIONAL: exact/normalized <=> reviewable + offsets; not_found/ambiguous <=> technical_rejected + NULL offsets.
--   * at most ONE current provenance row per (entity_kind, entity_id, field_key); replacement is version_and_supersede
--     inside one transaction (superseded_by FK is DEFERRABLE INITIALLY DEFERRED to allow old->new linking pre-insert).
--   * raw documents are evidence: evidential fields are IMMUTABLE via trigger; only curation fields may change.
--   * knowledge audit is APPEND-ONLY via triggers (no UPDATE, no DELETE).
--   * trusted sources are never hard-deleted (trigger); lifecycle is activate/deactivate only.
--   * all FKs are ON DELETE RESTRICT — the evidence chain can never be broken by a delete.

-- ─────────────────────────────────────────────────────────── 1) trusted sources
CREATE TABLE IF NOT EXISTS mk_trusted_sources (
  id                      TEXT PRIMARY KEY,
  source_name             TEXT NOT NULL,
  source_name_normalized  TEXT NOT NULL,
  source_kind             TEXT NOT NULL CHECK (source_kind IN
                            ('official_vendor','industry_db','regulator','retailer','community','manual_expert')),
  trust_tier              TEXT NOT NULL CHECK (trust_tier IN ('T0','T1','T2','T3')),
  base_domain             TEXT,
  base_domain_normalized  TEXT,
  license_note            TEXT,
  is_active               INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  notes                   TEXT,
  created_by              TEXT NOT NULL,
  created_at              TEXT NOT NULL,
  updated_at              TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_mk_sources_name_norm
  ON mk_trusted_sources(source_name_normalized);
CREATE UNIQUE INDEX IF NOT EXISTS ux_mk_sources_domain_norm
  ON mk_trusted_sources(base_domain_normalized) WHERE base_domain_normalized IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_mk_sources_tier_active ON mk_trusted_sources(trust_tier, is_active);

-- sources are never hard-deleted: deactivate instead (guards the evidence chain + history).
CREATE TRIGGER IF NOT EXISTS trg_mk_sources_no_delete
BEFORE DELETE ON mk_trusted_sources
BEGIN
  SELECT RAISE(ABORT, 'mk_trusted_sources rows cannot be deleted; deactivate instead');
END;

-- ─────────────────────────────────────────────────────────── 2) acquisition jobs
CREATE TABLE IF NOT EXISTS mk_acquisition_jobs (
  id           TEXT PRIMARY KEY,
  source_id    TEXT NOT NULL REFERENCES mk_trusted_sources(id) ON DELETE RESTRICT,
  target_kind  TEXT NOT NULL CHECK (target_kind IN ('device_model','brand_family','topic')),
  target_ref   TEXT NOT NULL,
  mode         TEXT NOT NULL CHECK (mode IN ('manual_paste','local_file','controlled_online')),
  status       TEXT NOT NULL CHECK (status IN
                 ('draft','captured','extracting','extracted','in_review','closed','failed')),
  error        TEXT,
  created_by   TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mk_jobs_status ON mk_acquisition_jobs(status, updated_at);
CREATE INDEX IF NOT EXISTS idx_mk_jobs_source ON mk_acquisition_jobs(source_id);
CREATE INDEX IF NOT EXISTS idx_mk_jobs_target ON mk_acquisition_jobs(target_kind, target_ref);

-- ─────────────────────────────────────────────────────────── 3) immutable raw documents
CREATE TABLE IF NOT EXISTS mk_raw_documents (
  id                     TEXT PRIMARY KEY,
  job_id                 TEXT NOT NULL REFERENCES mk_acquisition_jobs(id)  ON DELETE RESTRICT,
  source_id              TEXT NOT NULL REFERENCES mk_trusted_sources(id)   ON DELETE RESTRICT,
  source_ref             TEXT,
  source_title           TEXT,
  canonical_source_ref   TEXT,
  content_text           TEXT NOT NULL,
  content_sha256         TEXT NOT NULL,
  char_count             INTEGER NOT NULL CHECK (char_count >= 0),
  language               TEXT,
  region                 TEXT,
  mime_type              TEXT,
  character_encoding     TEXT,
  published_at           TEXT,
  retrieved_at           TEXT NOT NULL,
  capture_mode           TEXT NOT NULL CHECK (capture_mode IN ('manual_paste','local_file','controlled_online')),
  parser_version         TEXT NOT NULL,
  normalization_version  TEXT NOT NULL,
  license_note           TEXT,
  retention_state        TEXT NOT NULL DEFAULT 'active' CHECK (retention_state IN ('active','purgeable')),
  created_at             TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_mk_rawdoc_source_sha ON mk_raw_documents(source_id, content_sha256);
CREATE INDEX IF NOT EXISTS idx_mk_rawdoc_job ON mk_raw_documents(job_id);
CREATE INDEX IF NOT EXISTS idx_mk_rawdoc_retention ON mk_raw_documents(retention_state, retrieved_at);

-- evidential fields are immutable. ONLY these curation fields may be updated:
--   retention_state, source_title, canonical_source_ref, language, region, mime_type,
--   character_encoding, license_note.
CREATE TRIGGER IF NOT EXISTS trg_mk_rawdoc_immutable
BEFORE UPDATE ON mk_raw_documents
FOR EACH ROW
WHEN NEW.content_text            <> OLD.content_text
  OR NEW.content_sha256          <> OLD.content_sha256
  OR NEW.job_id                  <> OLD.job_id
  OR NEW.source_id               <> OLD.source_id
  OR NEW.capture_mode            <> OLD.capture_mode
  OR NEW.retrieved_at            <> OLD.retrieved_at
  OR NEW.parser_version          <> OLD.parser_version
  OR NEW.normalization_version   <> OLD.normalization_version
  OR NEW.char_count              <> OLD.char_count
  OR NEW.created_at              <> OLD.created_at
  OR COALESCE(NEW.source_ref,'')   <> COALESCE(OLD.source_ref,'')
  OR COALESCE(NEW.published_at,'') <> COALESCE(OLD.published_at,'')
  OR NEW.id                      <> OLD.id
BEGIN
  SELECT RAISE(ABORT, 'mk_raw_documents evidential fields are immutable');
END;

-- ─────────────────────────────────────────────────────────── 4) extracted claims (evidence contract)
CREATE TABLE IF NOT EXISTS mk_extracted_claims (
  id                          TEXT PRIMARY KEY,
  raw_document_id             TEXT NOT NULL REFERENCES mk_raw_documents(id)    ON DELETE RESTRICT,
  job_id                      TEXT NOT NULL REFERENCES mk_acquisition_jobs(id) ON DELETE RESTRICT,
  claim_fingerprint           TEXT NOT NULL,
  device_brand_hint           TEXT,
  device_model_hint           TEXT,
  region_hint                 TEXT,
  resolved_device_model_id    TEXT,
  field_key                   TEXT NOT NULL,
  field_value_raw             TEXT NOT NULL,
  field_value_normalized      TEXT,
  unit                        TEXT,
  evidence_quote_raw          TEXT NOT NULL,
  evidence_quote_normalized   TEXT NOT NULL,
  evidence_start_offset       INTEGER,
  evidence_end_offset         INTEGER,
  evidence_match_method       TEXT NOT NULL CHECK (evidence_match_method IN
                                ('exact','normalized','not_found','ambiguous')),
  extractor_kind              TEXT NOT NULL CHECK (extractor_kind IN ('ollama','manual')),
  extractor_model             TEXT,
  extractor_prompt_sha        TEXT,
  extractor_confidence        REAL CHECK (extractor_confidence IS NULL OR
                                (extractor_confidence >= 0.0 AND extractor_confidence <= 1.0)),
  status                      TEXT NOT NULL CHECK (status IN
                                ('technical_rejected','pending','approved','rejected','superseded')),
  technical_reject_reason     TEXT,
  conflict_group_id           TEXT,
  reviewed_by                 TEXT,
  reviewed_at                 TEXT,
  review_note                 TEXT,
  created_at                  TEXT NOT NULL,
  -- BIDIRECTIONAL evidence gate — no hybrid states possible:
  --   verified evidence  <=> reviewable status + complete offsets (end > start)
  --   unverified evidence <=> technical_rejected + NULL offsets
  CHECK (
    (evidence_match_method IN ('exact','normalized')
       AND status <> 'technical_rejected'
       AND evidence_start_offset IS NOT NULL
       AND evidence_end_offset IS NOT NULL
       AND evidence_end_offset > evidence_start_offset)
    OR
    (evidence_match_method IN ('not_found','ambiguous')
       AND status = 'technical_rejected'
       AND evidence_start_offset IS NULL
       AND evidence_end_offset IS NULL)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_mk_claims_fingerprint ON mk_extracted_claims(claim_fingerprint);
CREATE INDEX IF NOT EXISTS idx_mk_claims_doc ON mk_extracted_claims(raw_document_id);
CREATE INDEX IF NOT EXISTS idx_mk_claims_status ON mk_extracted_claims(status, created_at);
CREATE INDEX IF NOT EXISTS idx_mk_claims_device_field ON mk_extracted_claims(resolved_device_model_id, field_key);
CREATE INDEX IF NOT EXISTS idx_mk_claims_conflict ON mk_extracted_claims(conflict_group_id);

-- ─────────────────────────────────────────────────────────── 5) claim conflicts
-- NOTE (cycle review): claims.conflict_group_id is a plain group key (NOT an FK) — the only FK between the two
-- tables is winning_claim_id -> claims, nullable and DEFERRABLE so a conflict can be created and resolved inside
-- one transaction. There is therefore no FK cycle.
CREATE TABLE IF NOT EXISTS mk_claim_conflicts (
  id                TEXT PRIMARY KEY,
  group_key         TEXT NOT NULL,
  status            TEXT NOT NULL CHECK (status IN ('open','resolved')),
  winning_claim_id  TEXT REFERENCES mk_extracted_claims(id) ON DELETE RESTRICT
                      DEFERRABLE INITIALLY DEFERRED,
  detected_at       TEXT NOT NULL,
  resolved_by       TEXT,
  resolved_at       TEXT,
  resolution_note   TEXT,
  CHECK (status = 'open'
      OR (winning_claim_id IS NOT NULL AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_mk_conflict_open_group
  ON mk_claim_conflicts(group_key) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS idx_mk_conflict_status ON mk_claim_conflicts(status, detected_at);

-- ─────────────────────────────────────────────────────────── 6) per-field provenance (versioned)
CREATE TABLE IF NOT EXISTS mk_fact_provenance (
  id                            TEXT PRIMARY KEY,
  entity_kind                   TEXT NOT NULL CHECK (entity_kind IN ('device_profile','accessory_fact')),
  entity_id                     TEXT NOT NULL,
  field_key                     TEXT NOT NULL,
  claim_id                      TEXT NOT NULL REFERENCES mk_extracted_claims(id) ON DELETE RESTRICT,
  fact_version                  INTEGER NOT NULL CHECK (fact_version >= 1),
  approved_by                   TEXT NOT NULL,
  approved_at                   TEXT NOT NULL,
  is_current                    INTEGER NOT NULL DEFAULT 1 CHECK (is_current IN (0,1)),
  -- deferred so the replacement transaction can link old -> new BEFORE inserting the new row
  superseded_by_provenance_id   TEXT REFERENCES mk_fact_provenance(id) ON DELETE RESTRICT
                                  DEFERRABLE INITIALLY DEFERRED,
  CHECK ((is_current = 1 AND superseded_by_provenance_id IS NULL)
      OR (is_current = 0 AND superseded_by_provenance_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_mk_prov_current
  ON mk_fact_provenance(entity_kind, entity_id, field_key) WHERE is_current = 1;
CREATE UNIQUE INDEX IF NOT EXISTS ux_mk_prov_version
  ON mk_fact_provenance(entity_kind, entity_id, field_key, fact_version);
CREATE INDEX IF NOT EXISTS idx_mk_prov_claim ON mk_fact_provenance(claim_id);

-- ─────────────────────────────────────────────────────────── 7) local embeddings (used from 16D)
CREATE TABLE IF NOT EXISTS mk_embeddings (
  id           TEXT PRIMARY KEY,
  entity_kind  TEXT NOT NULL CHECK (entity_kind IN ('raw_document','claim','device_profile')),
  entity_id    TEXT NOT NULL,
  model        TEXT NOT NULL,
  dim          INTEGER NOT NULL CHECK (dim > 0),
  vector       BLOB NOT NULL,
  text_sha256  TEXT NOT NULL,
  created_at   TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_mk_embed_entity_model ON mk_embeddings(entity_kind, entity_id, model);

-- ─────────────────────────────────────────────────────────── 8) knowledge audit (independent, append-only)
CREATE TABLE IF NOT EXISTS mk_knowledge_audit_events (
  id              TEXT PRIMARY KEY,
  entity_kind     TEXT NOT NULL CHECK (entity_kind IN
                    ('trusted_source','acquisition_job','raw_document','claim','conflict','provenance','platform')),
  entity_id       TEXT,
  event_type      TEXT NOT NULL,
  actor_id        TEXT,
  details_json    TEXT,
  correlation_id  TEXT,
  created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mk_audit_entity ON mk_knowledge_audit_events(entity_kind, entity_id, created_at);
CREATE INDEX IF NOT EXISTS idx_mk_audit_correlation ON mk_knowledge_audit_events(correlation_id);
CREATE INDEX IF NOT EXISTS idx_mk_audit_type_time ON mk_knowledge_audit_events(event_type, created_at);

CREATE TRIGGER IF NOT EXISTS trg_mk_audit_no_update
BEFORE UPDATE ON mk_knowledge_audit_events
BEGIN
  SELECT RAISE(ABORT, 'mk_knowledge_audit_events is append-only (no UPDATE)');
END;

CREATE TRIGGER IF NOT EXISTS trg_mk_audit_no_delete
BEFORE DELETE ON mk_knowledge_audit_events
BEGIN
  SELECT RAISE(ABORT, 'mk_knowledge_audit_events is append-only (no DELETE)');
END;
