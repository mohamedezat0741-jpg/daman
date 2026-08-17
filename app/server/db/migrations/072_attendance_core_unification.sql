-- V8.7.4 Attendance Core Unification
-- This migration intentionally creates read-model helpers only. The source of truth remains:
-- 1) open drawer session + staff_shift_assignments for cashbox shifts
-- 2) open staff_attendance_sessions for attendance-only sessions

CREATE VIEW IF NOT EXISTS v_staff_current_attendance_state AS
WITH open_attendance AS (
  SELECT * FROM (
    SELECT a.*, ROW_NUMBER() OVER (PARTITION BY a.staff_id ORDER BY a.checked_in_at DESC, a.created_at DESC) as rn
    FROM staff_attendance_sessions a
    WHERE a.checked_out_at IS NULL
  ) WHERE rn = 1
),
open_shift AS (
  SELECT * FROM (
    SELECT ssa.staff_id, ssa.shift_id, ds.opened_at,
           ROW_NUMBER() OVER (PARTITION BY ssa.staff_id ORDER BY ds.opened_at DESC) as rn
    FROM staff_shift_assignments ssa
    JOIN drawer_sessions ds ON ds.id = ssa.shift_id
    WHERE ssa.released_at IS NULL AND ds.status = 'open'
  ) WHERE rn = 1
)
SELECT
  s.id as staff_id,
  CASE
    WHEN os.shift_id IS NOT NULL THEN 'SHIFT_OPEN'
    WHEN oa.id IS NOT NULL THEN 'ATTENDANCE_OPEN'
    ELSE 'ABSENT'
  END as attendance_status,
  COALESCE(os.shift_id, oa.id) as current_session_id,
  CASE
    WHEN os.shift_id IS NOT NULL THEN 'cashbox_shift'
    WHEN oa.id IS NOT NULL THEN 'attendance_only'
    ELSE 'none'
  END as current_mode,
  COALESCE(os.opened_at, oa.checked_in_at) as started_at
FROM staff s
LEFT JOIN open_shift os ON os.staff_id = s.id
LEFT JOIN open_attendance oa ON oa.staff_id = s.id;

CREATE INDEX IF NOT EXISTS idx_staff_attendance_sessions_open_state
ON staff_attendance_sessions(staff_id, checked_out_at, checked_in_at);
