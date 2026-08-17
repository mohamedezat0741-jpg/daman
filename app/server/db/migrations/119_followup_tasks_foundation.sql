-- Phase 106: Follow-up Tasks foundation. Additive new table ONLY — assignable, due-dated, completable
-- follow-up tasks across customer/staff/repair/sale. No foreign keys (target_id and source_ref_id are
-- polymorphic); target existence is validated read-only in the service layer. This migration does NOT
-- touch any existing table and performs no financial/inventory/lifecycle mutation.
CREATE TABLE IF NOT EXISTS followup_tasks (
  id TEXT PRIMARY KEY,
  task_type TEXT NOT NULL CHECK (task_type IN ('customer_followup','rep_followup','collection_reminder','repair_ready','repair_overdue','unpaid_invoice','inactive_customer','marketing_followup')),
  target_type TEXT NOT NULL CHECK (target_type IN ('customer','staff','repair','sale')),
  target_id TEXT,
  title TEXT NOT NULL,
  note TEXT,
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','done','dismissed','expired')),
  due_at TEXT,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','assistant_draft','intelligence','repair','invoice','customer','rep')),
  source_ref_id TEXT,
  assigned_to TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT,
  completed_by TEXT,
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_followup_status_due ON followup_tasks(status, due_at);
CREATE INDEX IF NOT EXISTS idx_followup_target ON followup_tasks(target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_followup_assignee ON followup_tasks(assigned_to, status);
CREATE INDEX IF NOT EXISTS idx_followup_source ON followup_tasks(source, source_ref_id);
