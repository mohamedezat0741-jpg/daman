-- 126: MKI-16F-R3 Evidence Request workflow. ADDITIVE ONLY: ONE new table + closed-domain CHECKs + single-row state
-- invariants + a legal-transition trigger + a status_version trigger + indexes. No existing table is altered; there
-- is NO backfill and NO data change beyond creating this (initially empty) table.
--
-- An evidence request records a GOVERNED need for a trusted source + document to resolve conflicting or unproven
-- legacy facts (first use: min_wattage semantic groups). It creates NO fact / provenance / claim by itself and
-- changes NO accessory-row lifecycle. A source / raw document / claim are LINKED (nullable FKs) as the request
-- progresses; the current state lives in explicit columns so it is never reconstructed from the append-only audit
-- alone. All FKs are ON DELETE RESTRICT (never CASCADE) so the evidence chain can never be broken by a delete.

CREATE TABLE IF NOT EXISTS mk_evidence_requests (
  id                     TEXT PRIMARY KEY,
  profile_id             TEXT NOT NULL REFERENCES mobile_device_profiles(id) ON DELETE RESTRICT,
  field_key              TEXT NOT NULL,
  semantic_group         TEXT NOT NULL,
  legacy_row_ids_json    TEXT NOT NULL,
  requested_source_tier  TEXT NOT NULL CHECK (requested_source_tier IN ('T0','T1','T2','T3')),
  reason                 TEXT NOT NULL,
  note                   TEXT,
  status                 TEXT NOT NULL CHECK (status IN
                           ('draft','requested','source_attached','document_ingested','extraction_ready',
                            'claim_created','under_review','resolved','deferred','cancelled')),
  status_version         INTEGER NOT NULL DEFAULT 1 CHECK (status_version >= 1),
  source_id              TEXT REFERENCES mk_trusted_sources(id)   ON DELETE RESTRICT,
  raw_document_id        TEXT REFERENCES mk_raw_documents(id)     ON DELETE RESTRICT,
  claim_id               TEXT REFERENCES mk_extracted_claims(id)  ON DELETE RESTRICT,
  request_fingerprint    TEXT NOT NULL,
  requested_by           TEXT NOT NULL,
  created_at             TEXT NOT NULL,
  updated_at             TEXT NOT NULL,
  resolved_at            TEXT,
  resolved_by            TEXT,
  deferred_at            TEXT,
  cancelled_at           TEXT,
  cancellation_reason    TEXT,
  -- JSON integrity (JSON1 is compiled into this runtime): the legacy row list must be a JSON ARRAY
  CHECK (json_valid(legacy_row_ids_json) AND json_type(legacy_row_ids_json) = 'array'),
  -- single-row STATE INVARIANTS (safe as CHECKs; no cross-row dependency):
  --   a source must exist once the request has moved past 'requested'
  CHECK (status NOT IN ('source_attached','document_ingested','extraction_ready','claim_created','under_review','resolved')
         OR source_id IS NOT NULL),
  --   a raw document must exist from 'document_ingested' onward
  CHECK (status NOT IN ('document_ingested','extraction_ready','claim_created','under_review','resolved')
         OR raw_document_id IS NOT NULL),
  --   a claim must exist from 'claim_created' onward
  CHECK (status NOT IN ('claim_created','under_review','resolved')
         OR claim_id IS NOT NULL),
  --   resolved requires resolution metadata + a claim
  CHECK (status <> 'resolved'  OR (resolved_at IS NOT NULL AND resolved_by IS NOT NULL AND claim_id IS NOT NULL)),
  --   deferred requires a timestamp
  CHECK (status <> 'deferred'  OR deferred_at IS NOT NULL),
  --   cancelled requires a timestamp + a non-empty reason
  CHECK (status <> 'cancelled' OR (cancelled_at IS NOT NULL AND cancellation_reason IS NOT NULL AND length(trim(cancellation_reason)) > 0))
);

-- idempotency: at most ONE OPEN request per identity fingerprint (resolved/cancelled are excluded so a new request
-- may be raised again after closure).
CREATE UNIQUE INDEX IF NOT EXISTS ux_mk_evreq_open_fingerprint
  ON mk_evidence_requests(request_fingerprint)
  WHERE status IN ('draft','requested','source_attached','document_ingested','extraction_ready','claim_created','under_review','deferred');
CREATE INDEX IF NOT EXISTS idx_mk_evreq_profile_field ON mk_evidence_requests(profile_id, field_key, status);
CREATE INDEX IF NOT EXISTS idx_mk_evreq_status        ON mk_evidence_requests(status, created_at);
CREATE INDEX IF NOT EXISTS idx_mk_evreq_source        ON mk_evidence_requests(source_id);
CREATE INDEX IF NOT EXISTS idx_mk_evreq_document      ON mk_evidence_requests(raw_document_id);
CREATE INDEX IF NOT EXISTS idx_mk_evreq_claim         ON mk_evidence_requests(claim_id);

-- LEGAL STATUS TRANSITION GRAPH — a status change is aborted unless it is one of the allowed edges. Any open state
-- may branch to 'deferred'; 'cancelled' is reachable only from draft/requested/deferred; 'resolved'/'cancelled' are
-- terminal. This forbids illegal jumps such as draft->resolved, requested->claim_created, cancelled->requested,
-- resolved->draft. The service ALSO enforces this contract (defence in depth).
CREATE TRIGGER IF NOT EXISTS trg_mk_evreq_transition
BEFORE UPDATE OF status ON mk_evidence_requests
FOR EACH ROW WHEN NEW.status <> OLD.status
BEGIN
  SELECT CASE WHEN NOT (
       (OLD.status = 'draft'             AND NEW.status IN ('requested','deferred','cancelled'))
    OR (OLD.status = 'requested'         AND NEW.status IN ('source_attached','deferred','cancelled'))
    OR (OLD.status = 'source_attached'   AND NEW.status IN ('document_ingested','deferred'))
    OR (OLD.status = 'document_ingested' AND NEW.status IN ('extraction_ready','deferred'))
    OR (OLD.status = 'extraction_ready'  AND NEW.status IN ('claim_created','deferred'))
    OR (OLD.status = 'claim_created'     AND NEW.status IN ('under_review','deferred'))
    OR (OLD.status = 'under_review'      AND NEW.status IN ('resolved','deferred'))
    OR (OLD.status = 'deferred'          AND NEW.status IN ('requested','cancelled'))
  ) THEN RAISE(ABORT, 'illegal evidence_request status transition') END;
END;

-- a status change MUST increment status_version by exactly 1 (optimistic concurrency; the service supplies the
-- expected prior version and stamps +1).
CREATE TRIGGER IF NOT EXISTS trg_mk_evreq_version
BEFORE UPDATE ON mk_evidence_requests
FOR EACH ROW WHEN NEW.status <> OLD.status AND NEW.status_version <> OLD.status_version + 1
BEGIN
  SELECT RAISE(ABORT, 'evidence_request status_version must increment by exactly 1 on a status change');
END;
