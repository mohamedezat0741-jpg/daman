import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 96 guard: read-only invoice tracking lookup (IPC + preload + ipc.ts type + UI). Source-content
// checks only — imports no production module, runs nothing.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from invoice-tracking-lookup guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
const handler = read('app/electron/ipc/handlers/register-operations.ts');
const preload = read('app/electron/preload.cts');
const ipcTypes = read('app/shared/types/ipc.ts');
const page = read('app/ui/modules/tracking/InvoiceTrackingPage.tsx');

function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

test('lookup IPC handler is permission-gated, read-only, and never calls ensureTrackingCode', () => {
  const idx = handler.indexOf("ipcMain.handle('tracking:invoice-lookup'");
  assert.notEqual(idx, -1, 'tracking:invoice-lookup handler must be registered');
  const next = handler.indexOf('ipcMain.handle(', idx + 10);
  const block = handler.slice(idx, next > 0 ? next : idx + 400);
  assert.match(block, /withPermission\('reports\.view'/, 'handler must be permission-gated (reports.view)');
  assert.match(block, /invoiceTrackingService\.lookupByTrackingCode\(/, 'handler must call lookupByTrackingCode');
  assert.doesNotMatch(block, /ensureTrackingCode/, 'lookup must NOT call ensureTrackingCode');
  assert.doesNotMatch(block, /createSale|INSERT|UPDATE|DELETE|cashbox/i, 'lookup handler must not mutate');
});

test('preload exposes the typed lookup bridge method (no raw invoke leakage)', () => {
  assert.match(preload, /lookupInvoiceTracking:\s*\(code: string\)\s*=>\s*ipcRenderer\.invoke\('tracking:invoice-lookup', code\)/);
});

test('ipc.ts declares the lookup bridge method returning QueryResult<InvoiceTrackingView | null>', () => {
  assert.match(ipcTypes, /lookupInvoiceTracking:\s*\(code: string\)\s*=>\s*Promise<QueryResult<InvoiceTrackingView \| null>>/);
});

test('lookup UI shows only safe fields and has no mutation / print / QR / PII', () => {
  const code = stripTsComments(page);
  for (const f of ['trackingCode', 'invoiceNo', 'status', 'createdAt', 'itemCount', 'total', 'paymentStatus', 'returned']) {
    assert.ok(code.includes(`result.${f}`), `UI should render result.${f}`);
  }
  for (const bad of ['cost', 'margin', 'ledger', 'createSale', 'qrcode', 'printDocument', 'createObjectURL', '.play(']) {
    assert.equal(code.toLowerCase().includes(bad.toLowerCase()), false, `UI must not reference ${bad}`);
  }
  assert.match(code, /window\.daman\.lookupInvoiceTracking\(/);
  assert.doesNotMatch(code, /ensureTrackingCode|createSale|sales:create|cashbox/i);
});
