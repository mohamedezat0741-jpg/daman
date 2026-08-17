import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 102 guard: read-only repair tracking lookup (IPC + preload + ipc.ts type + UI). Source-content
// checks only — imports no production module, runs nothing.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from repair-tracking-lookup guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
const handler = read('app/electron/ipc/handlers/register-operations.ts');
const preload = read('app/electron/preload.cts');
const ipcTypes = read('app/shared/types/ipc.ts');
const page = read('app/ui/modules/tracking/RepairTrackingPage.tsx');

function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

test('repair lookup IPC handler is gated by repairs.view, read-only, never ensureTrackingCode', () => {
  const idx = handler.indexOf("ipcMain.handle('tracking:repair-lookup'");
  assert.notEqual(idx, -1, 'tracking:repair-lookup handler must be registered');
  const next = handler.indexOf('ipcMain.handle(', idx + 10);
  const block = handler.slice(idx, next > 0 ? next : idx + 400);
  assert.match(block, /withPermission\('repairs\.view'/, 'handler must be permission-gated (repairs.view)');
  assert.match(block, /repairTrackingService\.lookupByTrackingCode\(/, 'handler must call lookupByTrackingCode');
  assert.doesNotMatch(block, /ensureTrackingCode/, 'lookup must NOT call ensureTrackingCode');
  assert.doesNotMatch(block, /createRepair|changeStatus|addPayment|INSERT|UPDATE|DELETE|cashbox|ledger/i, 'lookup handler must not mutate');
});

test('preload exposes the typed repair lookup bridge method (no raw invoke leakage)', () => {
  assert.match(preload, /lookupRepairTracking:\s*\(code: string\)\s*=>\s*ipcRenderer\.invoke\('tracking:repair-lookup', code\)/);
});

test('ipc.ts declares the repair lookup bridge method returning QueryResult<RepairTrackingView | null>', () => {
  assert.match(ipcTypes, /lookupRepairTracking:\s*\(code: string\)\s*=>\s*Promise<QueryResult<RepairTrackingView \| null>>/);
});

test('repair lookup UI shows only safe fields and has no PII / mutation / print / QR', () => {
  const code = stripTsComments(page);
  for (const f of ['trackingCode', 'repairNo', 'deviceName', 'status', 'createdAt', 'updatedAt', 'timeline']) {
    assert.ok(code.includes(`result.${f}`), `UI should render result.${f}`);
  }
  for (const bad of ['customer', 'phone', 'ledger', 'note', 'margin', 'profit', 'cost', 'createRepair', 'qrcode', 'printDocument', 'createObjectURL']) {
    assert.equal(code.toLowerCase().includes(bad.toLowerCase()), false, `UI must not reference ${bad}`);
  }
  assert.match(code, /window\.daman\.lookupRepairTracking\(/);
  assert.doesNotMatch(code, /ensureTrackingCode|changeStatus|addPayment|repairs:create|cashbox/i);
});
