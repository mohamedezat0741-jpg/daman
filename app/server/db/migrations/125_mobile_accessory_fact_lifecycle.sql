-- 125: MKI-16D Non-Destructive Legacy Fact Lifecycle for mobile_device_accessory_requirements.
-- ADDITIVE ONLY: six new lifecycle columns (via ADD COLUMN — no table rebuild, no data loss), three indexes and
-- three integrity triggers. Migration 124 and every earlier migration are untouched. Existing rows are backfilled
-- to lifecycle_status='active' / lifecycle_version=1 automatically by the column DEFAULTs — no UPDATE, no DELETE,
-- no id/value/source change. Invariants are enforced by TRIGGERS (a table-level CHECK would force a rebuild):
--   * lifecycle_status closed set {active, retired, superseded, invalidated} (column CHECK).
--   * active rows carry NO retirement metadata; retired/superseded/invalidated rows MUST carry retired_at +
--     retired_by + retirement_reason (BEFORE INSERT/UPDATE trigger, RAISE(ABORT)).
--   * superseded_by_requirement_id may never equal the row's own id (no self-supersession); deeper cycles are
--     prevented in code (the lifecycle service walks the chain before linking).
--   * lifecycle_version is a positive integer (column CHECK).
-- The runtime migration wrapper already runs each file inside one transaction and tolerates "duplicate column
-- name" (so re-applying is safe); this file therefore contains NO BEGIN/COMMIT of its own.

ALTER TABLE mobile_device_accessory_requirements
  ADD COLUMN lifecycle_status TEXT NOT NULL DEFAULT 'active'
  CHECK (lifecycle_status IN ('active','retired','superseded','invalidated'));

ALTER TABLE mobile_device_accessory_requirements
  ADD COLUMN retired_at TEXT NULL;

ALTER TABLE mobile_device_accessory_requirements
  ADD COLUMN retired_by TEXT NULL;

ALTER TABLE mobile_device_accessory_requirements
  ADD COLUMN retirement_reason TEXT NULL;

ALTER TABLE mobile_device_accessory_requirements
  ADD COLUMN superseded_by_requirement_id TEXT NULL
  REFERENCES mobile_device_accessory_requirements(id) ON DELETE RESTRICT;

ALTER TABLE mobile_device_accessory_requirements
  ADD COLUMN lifecycle_version INTEGER NOT NULL DEFAULT 1
  CHECK (lifecycle_version >= 1);

CREATE INDEX IF NOT EXISTS idx_mdar_profile_key_lifecycle
  ON mobile_device_accessory_requirements(mobile_device_profile_id, requirement_key, lifecycle_status);
CREATE INDEX IF NOT EXISTS idx_mdar_superseded_by
  ON mobile_device_accessory_requirements(superseded_by_requirement_id);
CREATE INDEX IF NOT EXISTS idx_mdar_source_lifecycle
  ON mobile_device_accessory_requirements(source_kind, lifecycle_status);

-- active rows must NOT carry retirement metadata; non-active rows MUST carry it (INSERT).
CREATE TRIGGER IF NOT EXISTS trg_mdar_lifecycle_insert
BEFORE INSERT ON mobile_device_accessory_requirements
FOR EACH ROW
WHEN (NEW.lifecycle_status = 'active'
        AND (NEW.retired_at IS NOT NULL OR NEW.retired_by IS NOT NULL OR NEW.retirement_reason IS NOT NULL))
     OR (NEW.lifecycle_status <> 'active'
        AND (NEW.retired_at IS NULL OR NEW.retired_by IS NULL OR NEW.retirement_reason IS NULL))
     OR (NEW.superseded_by_requirement_id IS NOT NULL AND NEW.superseded_by_requirement_id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'mdar lifecycle invariant violated on INSERT');
END;

-- same invariant on UPDATE (retirement transitions must fill metadata; reactivation must clear it).
CREATE TRIGGER IF NOT EXISTS trg_mdar_lifecycle_update
BEFORE UPDATE ON mobile_device_accessory_requirements
FOR EACH ROW
WHEN (NEW.lifecycle_status = 'active'
        AND (NEW.retired_at IS NOT NULL OR NEW.retired_by IS NOT NULL OR NEW.retirement_reason IS NOT NULL))
     OR (NEW.lifecycle_status <> 'active'
        AND (NEW.retired_at IS NULL OR NEW.retired_by IS NULL OR NEW.retirement_reason IS NULL))
     OR (NEW.superseded_by_requirement_id IS NOT NULL AND NEW.superseded_by_requirement_id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'mdar lifecycle invariant violated on UPDATE');
END;

-- NOTE: no BEFORE DELETE trigger is added here on purpose. Migration 122 declares
-- mobile_device_profile_id -> mobile_device_profiles ON DELETE CASCADE, and blocking DELETE at the row level would
-- break that cascade (and its existing schema test). "No DELETE" for the LEGACY LIFECYCLE is instead enforced by
-- the lifecycle service (it never issues DELETE — only lifecycle_status transitions) and a static safety guard.
