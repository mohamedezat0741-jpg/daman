-- V8.7.3 Unified Attendance State Surface
-- This view is the single read-model for current attendance state.
-- It prevents UI surfaces from treating shift attendance, attendance-only sessions, QR/PIN,
-- scanner and biometric actions as separate worlds.
CREATE VIEW IF NOT EXISTS attendance_unified_live_state AS
SELECT
  s.id AS staff_id,
  s.name AS staff_name,
  s.role AS staff_role,
  s.status AS staff_status,
  ssa.shift_id AS active_shift_id,
  ds.opened_at AS active_shift_started_at,
  att.id AS active_attendance_only_id,
  att.checked_in_at AS active_attendance_only_started_at,
  CASE
    WHEN s.status <> 'active' THEN 'blocked'
    WHEN ssa.shift_id IS NOT NULL AND cba.cashbox_id IS NOT NULL THEN 'operational_shift'
    WHEN ssa.shift_id IS NOT NULL THEN 'shift_without_cashbox'
    WHEN cba.cashbox_id IS NOT NULL THEN 'cashbox_without_shift'
    WHEN att.id IS NOT NULL THEN 'attendance_only'
    ELSE 'absent'
  END AS unified_attendance_state,
  CASE
    WHEN ssa.shift_id IS NOT NULL THEN 'shift_engine'
    WHEN att.id IS NOT NULL THEN COALESCE(att.attendance_source, 'manual')
    ELSE NULL
  END AS active_source,
  cba.cashbox_id AS active_cashbox_id,
  cb.name AS active_cashbox_name
FROM staff s
LEFT JOIN staff_shift_assignments ssa ON ssa.staff_id = s.id AND ssa.released_at IS NULL
LEFT JOIN drawer_sessions ds ON ds.id = ssa.shift_id AND ds.status = 'open'
LEFT JOIN staff_cashbox_assignments cba ON cba.staff_id = s.id AND cba.released_at IS NULL
LEFT JOIN cashboxes cb ON cb.id = cba.cashbox_id
LEFT JOIN staff_attendance_sessions att ON att.staff_id = s.id AND att.checked_out_at IS NULL;
