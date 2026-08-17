import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-14A guard: Supplier acceptance IPC bridge. preview/reconcile/reject read-only (compatibility.view);
// approve (compatibility.manage) stamps actor from session. All delegate to the acceptance service; wired in
// preload + ipc.ts; the block runs no direct SQL / no business/governed/messaging mutation.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const handler = read('app/electron/ipc/handlers/register-mobile-knowledge.ts');
const preload = read('app/electron/preload.cts');
const ipc = read('app/shared/types/ipc.ts');
const esc = (s: string) => s.replace(/[:.]/g, (m) => '\\' + m);
const VIEW: Array<[string, string]> = [
  ['mobileKnowledge:previewSupplierAcceptance', 'mobileKnowledgePreviewSupplierAcceptance'],
  ['mobileKnowledge:reconcileSupplierAcceptance', 'mobileKnowledgeReconcileSupplierAcceptance'],
  ['mobileKnowledge:rejectSupplierAcceptance', 'mobileKnowledgeRejectSupplierAcceptance'],
];
const MANAGE: Array<[string, string]> = [['mobileKnowledge:approveSupplierAcceptance', 'mobileKnowledgeApproveSupplierAcceptance']];

test('A. channels are permission-gated, delegate to the service, wired in preload + ipc.ts', () => {
  assert.ok(handler.includes('MobileKnowledgeSupplierAcceptanceService'), 'handler imports/uses the acceptance service');
  for (const [ch, bridge] of VIEW) {
    assert.match(handler, new RegExp(`ipcMain\\.handle\\(\\s*'${esc(ch)}'\\s*,\\s*withPermission\\('compatibility\\.view'`), `${ch} must be compatibility.view`);
    assert.match(preload, new RegExp(`${bridge}:\\s*\\(input: unknown\\)\\s*=>\\s*ipcRenderer\\.invoke\\('${esc(ch)}'`), `preload exposes ${bridge}`);
    assert.ok(ipc.includes(`${bridge}:`), `ipc.ts declares ${bridge}`);
  }
  for (const [ch, bridge] of MANAGE) {
    assert.match(handler, new RegExp(`ipcMain\\.handle\\(\\s*'${esc(ch)}'\\s*,\\s*withPermission\\('compatibility\\.manage'`), `${ch} must be compatibility.manage`);
    assert.match(preload, new RegExp(`${bridge}:\\s*\\(input: unknown\\)\\s*=>\\s*ipcRenderer\\.invoke\\('${esc(ch)}'`), `preload exposes ${bridge}`);
    assert.ok(ipc.includes(`${bridge}:`), `ipc.ts declares ${bridge}`);
  }
  assert.ok(handler.includes('mobileKnowledgeSupplierAcceptanceService.'), 'channels delegate to the acceptance service');
});

test('B. only approve mutates, and it stamps the actor from the session', () => {
  for (const [ch] of VIEW) assert.doesNotMatch(ch, /approve|create|update|delete/i, `${ch} must be read-only`);
  assert.match(handler, /approveAcceptance\(\{[\s\S]*actorId:\s*session\.user\.id/, 'approve stamps actorId from session.user.id');
});

test('C. the acceptance handler block runs no direct SQL / no business/governed/messaging tokens', () => {
  const start = handler.indexOf("'mobileKnowledge:previewSupplierAcceptance'");
  const end = handler.indexOf("'mobileKnowledge:getSupplierQualityDashboard'");
  assert.ok(start >= 0 && end > start, 'acceptance block precedes the MKI-13A dashboard block');
  const block = handler.slice(start, end);
  for (const bad of ['db.prepare', 'db.run', 'INSERT INTO', 'UPDATE ', 'DELETE FROM', 'createProduct(', 'updateProduct(', 'adjustStock', 'updatePrice', 'compatibility_profiles', 'device_profile_links', 'approveCompatibility', 'whatsapp', 'campaign', 'telegram']) {
    assert.ok(!block.includes(bad), `acceptance block must not reference: ${bad}`);
  }
});
