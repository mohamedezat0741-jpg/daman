import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 103B guard: repair tracking QR + payload population. Source-content checks only — the QR is
// additive/read-only on the receipt, the code is generated post-create (non-fatal), and listRepairs
// returns it for reprint. No DB mutation in builders, no PII in the QR.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from repair-qr-payload guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const ipc = read('app/shared/types/ipc.ts');
const builders = stripTsComments(read('app/server/services/print/builders.ts'));
const handler = read('app/electron/ipc/handlers/register-catalog.ts');
const query = read('app/server/services/query.service.ts');
const page = stripTsComments(read('app/ui/modules/repairs/RepairsPage.tsx'));

test('RepairOrderPrintPayload has optional publicTrackingCode', () => {
  const start = ipc.indexOf('interface RepairOrderPrintPayload');
  const block = ipc.slice(start, ipc.indexOf('}', start) + 1);
  assert.match(block, /publicTrackingCode\?: string;/);
});

test('repairs:create enriches result via ensureTrackingCode AFTER createRepair, non-fatally', () => {
  const idx = handler.indexOf("ipcMain.handle('repairs:create'");
  assert.notEqual(idx, -1, 'repairs:create handler must be registered');
  const next = handler.indexOf("ipcMain.handle('", idx + 10);
  const block = handler.slice(idx, next > 0 ? next : idx + 900);
  const createIdx = block.indexOf('createRepair(');
  const ensureIdx = block.indexOf('ensureTrackingCode(');
  assert.ok(createIdx >= 0 && ensureIdx > createIdx, 'ensureTrackingCode must run AFTER createRepair');
  assert.match(block, /repairTrackingService\.ensureTrackingCode\(result\.repairId\)/);
  assert.match(block, /publicTrackingCode:/);
  assert.match(block, /try\s*\{[\s\S]*ensureTrackingCode[\s\S]*\}\s*catch/, 'must be inside try/catch');
  assert.match(block, /console\.warn\([^)]*tracking/i, 'failure must log a non-fatal warning');
  assert.doesNotMatch(block, /addPayment|changeStatus|postRepairCharge|cashbox|customer_ledger|repair_payments/i, 'must not touch financial flows');
});

test('listRepairs returns public_tracking_code as publicTrackingCode (additive, read-only)', () => {
  assert.match(query, /r\.public_tracking_code as publicTrackingCode/i);
});

test('RepairsPage passes publicTrackingCode on create and reprint', () => {
  assert.match(page, /publicTrackingCode: payload\.publicTrackingCode/);
  assert.match(page, /publicTrackingCode: selectedRepair\.publicTrackingCode/);
});

test('repair builders render the tracking QR conditionally via the shared helper; no DB/ensure/mutation/PII', () => {
  const start = builders.indexOf('export async function buildRepairA4');
  const end = builders.indexOf('export function buildWalletTransferA4', start);
  const block = builders.slice(start, end > 0 ? end : start + 2500);
  const occ = (block.match(/buildTrackingQrBlock\(payload\.publicTrackingCode\)/g) || []).length;
  assert.ok(occ >= 2, 'both repair builders must inject the tracking QR from payload.publicTrackingCode');
  assert.doesNotMatch(block, /ensureTrackingCode/, 'builders must not generate codes');
  assert.doesNotMatch(block, /db\.prepare|INSERT INTO|UPDATE\s+\w+\s+SET|DELETE FROM/i, 'builders must not access DB');
  // the QR must be built from the code only — never from customer fields
  assert.doesNotMatch(block, /buildTrackingQrBlock\([^)]*customer/i, 'QR must not encode customer data');
});
