import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 101 guard: repair public tracking foundation. Source-content checks that the migration is
// additive-only, the service reuses the shared util and only writes the tracking code (no financial
// mutation), and the safe view exposes no PII / internal id / ledger / notes / cost. No DB / no app run.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from repair-tracking guard');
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
const migration = read('app/server/db/migrations/118_repairs_public_tracking_code.sql');
const service = read('app/server/services/tracking/repair-tracking.service.ts');

test('migration 118 is additive-only on repairs (column + partial unique index; no DROP/UPDATE/financial)', () => {
  const sql = stripSqlComments(migration);
  assert.match(sql, /ALTER TABLE repairs ADD COLUMN public_tracking_code TEXT/);
  assert.match(sql, /CREATE UNIQUE INDEX[\s\S]*idx_repairs_public_tracking_code[\s\S]*WHERE public_tracking_code IS NOT NULL/);
  assert.doesNotMatch(sql, /\bDROP\b/i);
  assert.doesNotMatch(sql, /\bUPDATE\b/i, 'must not touch existing rows / no backfill');
  assert.doesNotMatch(sql, /ADD COLUMN\s+(?!public_tracking_code)/i, 'only the tracking-code column is added');
  assert.doesNotMatch(sql, /repair_payments|customer_ledger|cashbox|wallet|terminal/i, 'no financial table touched');
});

test('service reuses the shared tracking-code util (no new util)', () => {
  assert.match(service, /from '\.\.\/\.\.\/\.\.\/shared\/tracking\/tracking-code\.js'/);
  assert.match(service, /encodeTrackingCode\(randomBytes\(10\)\)/);
  assert.match(service, /isValidTrackingCode\(normalized\)/);
  assert.match(service, /normalizeTrackingCodeInput\(/);
});

test('RepairTrackingView (shared types) is a SAFE view (no PII / internal id / ledger / note / cost / margin / profit)', () => {
  const types = stripTsComments(read('app/shared/types/ipc.ts'));
  const start = types.indexOf('interface RepairTrackingView');
  assert.notEqual(start, -1, 'RepairTrackingView must be declared in shared/types/ipc.ts');
  // the interface has a nested `}` from timeline Array<{...}>, so take the 2nd closing brace
  const viewBlock = types.slice(start, types.indexOf('}', types.indexOf('}', start) + 1) + 1).toLowerCase();
  for (const leak of ['customer', 'phone', 'ledger', 'note', 'margin', 'profit', 'cost', 'customerid', 'repair_id']) {
    assert.equal(viewBlock.includes(leak), false, `view must not expose ${leak}`);
  }
});

test('repair tracking service only writes the tracking code and performs no financial/status mutation', () => {
  const code = stripTsComments(service);
  assert.match(code, /UPDATE repairs SET public_tracking_code/);
  assert.doesNotMatch(code, /UPDATE\s+repairs\s+SET\s+(?!public_tracking_code)/i, 'must not mutate any other repairs column (status/delivered_at/etc.)');
  assert.doesNotMatch(code, /(UPDATE|INSERT INTO|DELETE FROM)\s+repair_payments/i, 'must not mutate repair_payments');
  assert.doesNotMatch(code, /customer_ledger/i, 'must not touch customer ledgers');
  assert.doesNotMatch(code, /cashbox|wallet|terminal/i, 'must not touch payment channels');
  assert.doesNotMatch(code, /delivered_at/i, 'must not touch delivered_at');
  assert.doesNotMatch(code, /postRepairCharge|changeStatus/i, 'must not invoke financial/status flows');
  assert.doesNotMatch(code, /\bnote\b/i, 'timeline must exclude repair_status_history notes');
  assert.doesNotMatch(code, /customer/i, 'must not read/return customer PII');
});

test('lookup is read-only and timeline reads only status + timestamp', () => {
  const code = stripTsComments(service);
  assert.match(code, /lookupByTrackingCode\(code: string\): RepairTrackingView \| null/);
  assert.match(code, /SELECT new_status AS status, changed_at AS at/);
  assert.doesNotMatch(code, /repair_status_history[\s\S]*\bnote\b/i, 'status history note must not be selected');
});
