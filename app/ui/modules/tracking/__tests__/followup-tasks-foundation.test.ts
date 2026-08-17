import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 106 guard: Follow-up Tasks foundation. Source-content checks that the migration is additive
// (table + CHECKs + 4 indexes, no FK) and the service writes ONLY followup_tasks, validates enums +
// target existence read-only, audits, and has NO WhatsApp/assistant/financial/UI coupling. No DB/app run.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from followup foundation guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripSqlComments(s: string): string {
  return s.split('\n').map((l) => { const i = l.indexOf('--'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const migration = stripSqlComments(read('app/server/db/migrations/119_followup_tasks_foundation.sql'));
const service = stripTsComments(read('app/server/services/followup-task.service.ts'));

test('migration 119 creates followup_tasks with all fields, additive, no FK', () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS followup_tasks/);
  for (const f of ['id', 'task_type', 'target_type', 'target_id', 'title', 'note', 'priority', 'status',
    'due_at', 'source', 'source_ref_id', 'assigned_to', 'created_by', 'created_at', 'updated_at',
    'completed_by', 'completed_at']) {
    assert.match(migration, new RegExp(`\\b${f}\\b`), `field ${f} must exist`);
  }
  assert.doesNotMatch(migration, /FOREIGN KEY|REFERENCES/i, 'must have no foreign keys');
  assert.doesNotMatch(migration, /\bDROP\b|\bALTER\b/i, 'must be additive (no DROP/ALTER)');
});

test('migration 119 declares all CHECK enum constraints', () => {
  assert.match(migration, /task_type[\s\S]*CHECK[\s\S]*'customer_followup'[\s\S]*'marketing_followup'/);
  assert.match(migration, /target_type[\s\S]*CHECK[\s\S]*'customer'[\s\S]*'sale'/);
  assert.match(migration, /priority[\s\S]*CHECK[\s\S]*'low'[\s\S]*'high'/);
  assert.match(migration, /status[\s\S]*CHECK[\s\S]*'open'[\s\S]*'expired'/);
  assert.match(migration, /source[\s\S]*CHECK[\s\S]*'manual'[\s\S]*'rep'/);
});

test('migration 119 declares all four indexes', () => {
  for (const idx of ['idx_followup_status_due', 'idx_followup_target', 'idx_followup_assignee', 'idx_followup_source']) {
    assert.match(migration, new RegExp(`CREATE INDEX IF NOT EXISTS ${idx} ON followup_tasks`));
  }
});

test('service validates enums and target existence (read-only)', () => {
  for (const e of ['TASK_TYPES', 'TARGET_TYPES', 'PRIORITIES', 'STATUSES', 'SOURCES']) {
    assert.match(service, new RegExp(e), `enum list ${e} must exist`);
  }
  assert.match(service, /assertEnum/);
  assert.match(service, /assertTargetExists/);
  assert.match(service, /SELECT 1 AS ok FROM \$\{table\} WHERE id = \?/, 'target existence is a read-only SELECT');
  assert.match(service, /title[\s\S]*trim\(\)/);
  assert.match(service, /followup_title_required/);
});

test('service writes ONLY followup_tasks and audits create + transition', () => {
  assert.match(service, /INSERT INTO\s+followup_tasks/);
  assert.match(service, /UPDATE followup_tasks SET/);
  assert.doesNotMatch(service, /INSERT INTO\s+(?!followup_tasks)/i, 'no INSERT into any other table');
  assert.doesNotMatch(service, /UPDATE\s+(?!followup_tasks)/i, 'no UPDATE of any other table');
  assert.doesNotMatch(service, /DELETE FROM/i, 'no deletes');
  const audits = (service.match(/this\.auditService\.record\(/g) || []).length;
  assert.ok(audits >= 2, 'create and transition must both audit');
});

test('service has NO WhatsApp / assistant-approval / financial / UI coupling', () => {
  assert.doesNotMatch(service, /queueMessage|processQueue|sendQueueItemNow|sendMessage|sendMessageWithAttachment/i, 'no WhatsApp send/queue (Phase 110 drafts are text-only)');
  assert.doesNotMatch(service, /assistantDraft|approvalService|createApprovalRequest|ALLOWED_DRAFT_TYPES|intentRegistry/i, 'no assistant/approval integration');
  assert.doesNotMatch(service, /cashbox|customer_ledger|repair_payments|adjustLoyalty|addCustomerPayment|postRepairCharge/i, 'no financial coupling');
  // Phase 108: read-only suggestions may READ sale_payments (SUM for unpaid detection) — never mutate it.
  assert.doesNotMatch(service, /(INSERT INTO|UPDATE|DELETE FROM)\s+sale_payments/i, 'sale_payments must stay read-only');
  assert.doesNotMatch(service, /INSERT INTO\s+(customers|sales|repairs|staff)\b|UPDATE\s+(customers|sales|repairs|staff)\b/i, 'no mutation of existing entity tables');
  assert.doesNotMatch(service, /ipcRenderer|window\.daman|preload/i, 'no UI/preload coupling');
});
