-- V8.4 Shift Discipline + Test Mode
-- Short test shifts are allowed for development/verification, but they are marked and can be excluded from payroll/intelligence.

ALTER TABLE drawer_sessions ADD COLUMN is_test_shift INTEGER NOT NULL DEFAULT 0;
ALTER TABLE drawer_sessions ADD COLUMN discipline_mode TEXT NOT NULL DEFAULT 'production';
ALTER TABLE drawer_sessions ADD COLUMN min_close_minutes INTEGER NOT NULL DEFAULT 15;
ALTER TABLE drawer_sessions ADD COLUMN min_payroll_minutes INTEGER NOT NULL DEFAULT 30;
ALTER TABLE drawer_sessions ADD COLUMN discipline_note TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_drawer_sessions_test_mode
  ON drawer_sessions(is_test_shift, status, opened_at);
