-- V8.1 Staff Core System
-- Staff is an operational workforce entity, intentionally independent from users.

CREATE TABLE IF NOT EXISTS staff (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NULL,
  role TEXT NOT NULL CHECK (role IN ('sales', 'cashier', 'shift_lead', 'technician', 'manager', 'other')),
  user_id TEXT NULL UNIQUE,
  base_salary REAL NOT NULL DEFAULT 0,
  commission_scheme_id TEXT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'suspended')),
  created_at TEXT NOT NULL,
  updated_at TEXT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_staff_role_status ON staff(role, status, name);
CREATE INDEX IF NOT EXISTS idx_staff_user ON staff(user_id) WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS staff_cashbox_assignments (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL,
  cashbox_id TEXT NOT NULL,
  assigned_at TEXT NOT NULL,
  released_at TEXT NULL,
  assigned_by TEXT NOT NULL,
  note TEXT NULL,
  FOREIGN KEY (staff_id) REFERENCES staff(id),
  FOREIGN KEY (cashbox_id) REFERENCES cashboxes(id),
  FOREIGN KEY (assigned_by) REFERENCES users(id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_staff_cashbox_active_unique
  ON staff_cashbox_assignments(cashbox_id)
  WHERE released_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_staff_cashbox_staff_active
  ON staff_cashbox_assignments(staff_id, released_at, assigned_at DESC);

CREATE TABLE IF NOT EXISTS staff_shift_assignments (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL,
  shift_id TEXT NOT NULL,
  assigned_at TEXT NOT NULL,
  released_at TEXT NULL,
  assigned_by TEXT NOT NULL,
  note TEXT NULL,
  FOREIGN KEY (staff_id) REFERENCES staff(id),
  FOREIGN KEY (shift_id) REFERENCES drawer_sessions(id),
  FOREIGN KEY (assigned_by) REFERENCES users(id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_staff_shift_active_unique
  ON staff_shift_assignments(shift_id, staff_id)
  WHERE released_at IS NULL;

ALTER TABLE sales ADD COLUMN staff_id TEXT NULL REFERENCES staff(id);
ALTER TABLE cashbox_transactions ADD COLUMN actor_staff_id TEXT NULL REFERENCES staff(id);
ALTER TABLE fraud_flags ADD COLUMN staff_id TEXT NULL REFERENCES staff(id);
ALTER TABLE intelligence_logs ADD COLUMN staff_id TEXT NULL REFERENCES staff(id);

CREATE INDEX IF NOT EXISTS idx_sales_staff ON sales(staff_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cashbox_transactions_actor_staff ON cashbox_transactions(actor_staff_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fraud_flags_staff_status ON fraud_flags(staff_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_intelligence_logs_staff ON intelligence_logs(staff_id, created_at DESC);
