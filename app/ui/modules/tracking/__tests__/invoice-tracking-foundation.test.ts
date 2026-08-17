import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TRACKING_CODE_RE,
  isValidTrackingCode,
  encodeTrackingCode,
  normalizeTrackingCodeInput,
} from '../../../../shared/tracking/tracking-code.js';

// Phase 95B guard: invoice public tracking foundation. Behavioral checks on the pure code util +
// source-content checks that the migration is additive-only and the service exposes a safe view and
// never mutates financial state. No DB / no app run.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from invoice-tracking guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
const migration = read('app/server/db/migrations/117_sales_public_tracking_code.sql');
const service = read('app/server/services/tracking/invoice-tracking.service.ts');
const ipcTypes = read('app/shared/types/ipc.ts');

test('valid tracking codes are accepted', () => {
  assert.ok(isValidTrackingCode('TRK-0123456789'));
  assert.ok(isValidTrackingCode('TRK-ABCDEFGHJK'));
  assert.match('TRK-ABCDEFGHJK', TRACKING_CODE_RE);
});

test('ambiguous chars and malformed codes are rejected', () => {
  assert.equal(isValidTrackingCode('TRK-ILOUILOUIL'), false); // I, L, O, U excluded
  assert.equal(isValidTrackingCode('TRK-SHORT'), false);
  assert.equal(isValidTrackingCode('XYZ-0123456789'), false);
  assert.equal(isValidTrackingCode('TRK-0123456789X'), false); // too long
  assert.equal(isValidTrackingCode('trk-0123456789'), false); // lowercase (pre-normalization)
  assert.equal(isValidTrackingCode(''), false);
});

test('encodeTrackingCode is deterministic, valid, and varies by input', () => {
  const a = encodeTrackingCode(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
  const b = encodeTrackingCode(new Uint8Array([9, 8, 7, 6, 5, 4, 3, 2, 1, 0]));
  assert.match(a, TRACKING_CODE_RE);
  assert.match(b, TRACKING_CODE_RE);
  assert.notEqual(a, b);
  assert.equal(encodeTrackingCode(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])), a);
});

test('normalizeTrackingCodeInput trims, uppercases, and strips whitespace', () => {
  assert.equal(normalizeTrackingCodeInput('  trk-abcdefghjk  '), 'TRK-ABCDEFGHJK');
  assert.equal(normalizeTrackingCodeInput('trk- abcd efgh jk'), 'TRK-ABCDEFGHJK');
});

function stripSqlComments(s: string): string {
  return s.split('\n').map((l) => { const i = l.indexOf('--'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

test('migration 117 is additive-only (column + partial unique index; no DROP; no financial ALTER)', () => {
  const sql = stripSqlComments(migration);
  assert.match(sql, /ADD COLUMN public_tracking_code TEXT/);
  assert.match(sql, /CREATE UNIQUE INDEX[\s\S]*public_tracking_code[\s\S]*WHERE public_tracking_code IS NOT NULL/);
  assert.doesNotMatch(sql, /\bDROP\b/i);
  assert.doesNotMatch(sql, /SET\s+(total|tax_total|discount_total|subtotal)/i);
  assert.doesNotMatch(sql, /ADD COLUMN\s+(?!public_tracking_code)/i);
});

test('InvoiceTrackingView (shared types) is a SAFE view with no cost/margin/PII/internal-id fields', () => {
  const types = stripTsComments(ipcTypes);
  const start = types.indexOf('interface InvoiceTrackingView');
  assert.notEqual(start, -1, 'InvoiceTrackingView must be declared in shared/types/ipc.ts');
  const viewBlock = types.slice(start, types.indexOf('}', start) + 1).toLowerCase();
  for (const leak of ['cost', 'margin', 'customer', 'ledger', 'profit', 'phone']) {
    assert.equal(viewBlock.includes(leak), false, `view must not expose ${leak}`);
  }
});

test('invoice tracking service performs no financial mutation (only writes the tracking code)', () => {
  const code = stripTsComments(service);
  assert.doesNotMatch(code, /createSale/);
  assert.doesNotMatch(code, /cashbox/i);
  assert.doesNotMatch(code, /INSERT INTO (sales|sale_payments)\b/i);
  assert.doesNotMatch(code, /UPDATE sale_payments/i);
  assert.doesNotMatch(code, /UPDATE\s+sales\s+SET\s+(?!public_tracking_code)/i);
  assert.doesNotMatch(code, /SET\s+(total|tax_total|discount_total|subtotal)/i);
  assert.match(code, /UPDATE sales SET public_tracking_code/);
});
