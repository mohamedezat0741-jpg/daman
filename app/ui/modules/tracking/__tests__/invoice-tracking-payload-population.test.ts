import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 98B guard: the public tracking code is attached to NEW sale receipts in the sales:create handler
// (post-createSale, non-fatal). Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from payload-population guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

const handler = read('app/electron/ipc/handlers/register-operations.ts');
const idx = handler.indexOf("ipcMain.handle('sales:create'");
const next = handler.indexOf("ipcMain.handle('returns:create'", idx);
const block = handler.slice(idx, next > 0 ? next : idx + 900);

test('sales:create attaches the tracking code AFTER createSale, non-fatally', () => {
  assert.match(block, /await salesService\.createSale\(/, 'must await createSale');
  const createIdx = block.indexOf('createSale(');
  const ensureIdx = block.indexOf('ensureTrackingCode(');
  assert.ok(createIdx >= 0 && ensureIdx > createIdx, 'ensureTrackingCode must be called AFTER createSale');
  assert.match(block, /invoiceTrackingService\.ensureTrackingCode\(result\.saleId\)/);
  assert.match(block, /result\.printRequest\.payload\.publicTrackingCode\s*=/);
  assert.match(block, /try\s*\{[\s\S]*ensureTrackingCode[\s\S]*\}\s*catch/, 'enrichment must be inside try/catch');
  assert.match(block, /console\.warn\([^)]*tracking/i, 'failure must log a non-fatal warning');
});

test('sales:create handler adds no financial mutation; the createSale call is unchanged', () => {
  const code = stripTsComments(block);
  for (const bad of ['cashbox', 'tax_total', 'discount_total', 'UPDATE sale_payments', 'INSERT INTO sale']) {
    assert.equal(code.includes(bad), false, `handler must not add financial op: ${bad}`);
  }
  assert.match(code, /salesService\.createSale\(stamped\)/, 'the existing createSale call must remain the financial path');
});

test('no old-invoice backfill loop in the handler', () => {
  assert.doesNotMatch(stripTsComments(block), /backfill|forEach[\s\S]*ensureTrackingCode|for\s*\([\s\S]*ensureTrackingCode/i);
});

test('createSale called exactly once, no early return before enrichment, ends with return result', () => {
  const code = stripTsComments(block);
  // exactly ONE createSale call (no leftover unreachable duplicate)
  const calls = (code.match(/salesService\.createSale\(/g) || []).length;
  assert.equal(calls, 1, 'createSale must be called exactly once');
  // the old unreachable-causing line must NOT exist
  assert.doesNotMatch(code, /return\s+salesService\.createSale\(/, 'must not return createSale directly (would skip enrichment)');
  assert.match(code, /const result = await salesService\.createSale\(stamped\)/);
  // no return between createSale and ensureTrackingCode
  const between = code.slice(code.indexOf('createSale(stamped)'), code.indexOf('ensureTrackingCode('));
  assert.doesNotMatch(between, /\breturn\b/, 'no return may occur before ensureTrackingCode');
  // try/catch present and the handler's final statement returns the enriched result
  assert.match(code, /\btry\s*\{/);
  assert.match(code, /\}\s*catch\s*\(error\)\s*\{/);
  const lastRet = code.lastIndexOf('return ');
  assert.ok(lastRet >= 0 && code.slice(lastRet).startsWith('return result'), 'handler must end by returning result');
});
