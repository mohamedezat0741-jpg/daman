-- V8.2 Shift Engine
-- Shift is now the workforce anchor. Cashbox assignment is only valid inside an open staff shift context.

CREATE TABLE IF NOT EXISTS staff_shift_events (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL,
  shift_id TEXT NULL,
  cashbox_id TEXT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('shift.opened', 'shift.attached', 'shift.closed', 'cashbox.assigned', 'cashbox.released', 'state.blocked')),
  from_state TEXT NULL,
  to_state TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  reason TEXT NULL,
  metadata_json TEXT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (staff_id) REFERENCES staff(id),
  FOREIGN KEY (shift_id) REFERENCES drawer_sessions(id),
  FOREIGN KEY (cashbox_id) REFERENCES cashboxes(id),
  FOREIGN KEY (actor_user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_staff_shift_events_staff_time ON staff_shift_events(staff_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_staff_shift_events_shift_time ON staff_shift_events(shift_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_staff_shift_events_cashbox_time ON staff_shift_events(cashbox_id, created_at DESC);

-- Normalize old V8.1 fallback rows before adding strict active-context indexes.
UPDATE staff_shift_assignments
SET released_at = datetime('now')
WHERE released_at IS NULL
  AND rowid NOT IN (
    SELECT MAX(rowid)
    FROM staff_shift_assignments
    WHERE released_at IS NULL
    GROUP BY staff_id
  );

UPDATE staff_cashbox_assignments
SET released_at = datetime('now')
WHERE released_at IS NULL
  AND rowid NOT IN (
    SELECT MAX(rowid)
    FROM staff_cashbox_assignments
    WHERE released_at IS NULL
    GROUP BY staff_id
  );

UPDATE staff_cashbox_assignments
SET released_at = datetime('now')
WHERE released_at IS NULL
  AND rowid NOT IN (
    SELECT MAX(rowid)
    FROM staff_cashbox_assignments
    WHERE released_at IS NULL
    GROUP BY cashbox_id
  );

CREATE UNIQUE INDEX IF NOT EXISTS idx_staff_single_active_shift
  ON staff_shift_assignments(staff_id)
  WHERE released_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_staff_single_active_cashbox
  ON staff_cashbox_assignments(staff_id)
  WHERE released_at IS NULL;
