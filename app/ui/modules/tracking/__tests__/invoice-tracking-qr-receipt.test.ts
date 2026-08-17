import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 97 guard: invoice tracking QR on receipts is ADDITIVE and read-only. Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from receipt-qr guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const builders = stripTsComments(read('app/server/services/print/builders.ts'));

test('tracking QR helper is conditional and encodes the code string only (no PII/id/totals)', () => {
  assert.match(builders, /async function buildTrackingQrBlock\(code: string \| undefined\)/);
  assert.match(builders, /if \(!code \|\| !isValidTrackingCode\(code\)\) return ''/, 'QR must render only for a valid present code');
  assert.match(builders, /QRCode\.toDataURL\(code,/, 'QR must encode the tracking code STRING only');
  const start = builders.indexOf('async function buildTrackingQrBlock');
  const end = builders.indexOf('export async function buildSaleA4', start);
  const block = builders.slice(start, end > 0 ? end : start + 800);
  for (const bad of ['customerPhone', 'customerName', 'saleId', 'total', 'subtotal', 'ledger']) {
    assert.equal(block.includes(bad), false, `tracking QR block must not include ${bad}`);
  }
});

test('print builder performs no DB access / no mutation / no ensureTrackingCode', () => {
  assert.doesNotMatch(builders, /ensureTrackingCode/);
  assert.doesNotMatch(builders, /from '[^']*db\/database/);
  assert.doesNotMatch(builders, /db\.prepare|INSERT INTO|UPDATE\s+\w+\s+SET|DELETE FROM/i);
});

test('both sale builders render the tracking block additively; company QR + totals preserved', () => {
  assert.match(builders, /const trackingQrHtml = await buildTrackingQrBlock\(payload\.publicTrackingCode\)/);
  assert.match(builders, /qr-wrap[\s\S]*qrDataUrl/, 'existing company website QR must remain');
  assert.match(builders, /الإجمالي النهائي|الصافي/, 'totals rows must remain');
  assert.match(builders, /payload\.total/, 'final total must still render');
});

test('SaleReceiptPayload exposes optional publicTrackingCode (additive contract field)', () => {
  const ipc = read('app/shared/types/ipc.ts');
  const start = ipc.indexOf('interface SaleReceiptPayload');
  const block = ipc.slice(start, ipc.indexOf('}', start) + 1);
  assert.match(block, /publicTrackingCode\?: string;/);
});
