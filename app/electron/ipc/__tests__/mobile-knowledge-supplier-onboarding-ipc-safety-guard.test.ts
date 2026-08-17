import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-11A guard: Supplier Onboarding IPC/preload bridge. list/get/analyze gated by compatibility.view;
// create/update/deactivate/approve gated by compatibility.manage with actor stamped from session. All channels
// delegate to the onboarding service, are wired in preload + ipc.ts, and the block runs no direct SQL / no
// business/governed/messaging mutation.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
const handler = read('app/electron/ipc/handlers/register-mobile-knowledge.ts');
const preload = read('app/electron/preload.cts');
const ipc = read('app/shared/types/ipc.ts');

const VIEW: Array<[string, string]> = [
  ['mobileKnowledge:listSourceSuppliers', 'mobileKnowledgeListSourceSuppliers'],
  ['mobileKnowledge:getSourceSupplier', 'mobileKnowledgeGetSourceSupplier'],
  ['mobileKnowledge:listSourceMappingTemplates', 'mobileKnowledgeListSourceMappingTemplates'],
  ['mobileKnowledge:getSourceMappingTemplate', 'mobileKnowledgeGetSourceMappingTemplate'],
  ['mobileKnowledge:analyzeSourceWithTemplate', 'mobileKnowledgeAnalyzeSourceWithTemplate'],
];
const MANAGE: Array<[string, string]> = [
  ['mobileKnowledge:createSourceSupplier', 'mobileKnowledgeCreateSourceSupplier'],
  ['mobileKnowledge:updateSourceSupplier', 'mobileKnowledgeUpdateSourceSupplier'],
  ['mobileKnowledge:createSourceMappingTemplate', 'mobileKnowledgeCreateSourceMappingTemplate'],
  ['mobileKnowledge:updateSourceMappingTemplate', 'mobileKnowledgeUpdateSourceMappingTemplate'],
  ['mobileKnowledge:deactivateSourceMappingTemplate', 'mobileKnowledgeDeactivateSourceMappingTemplate'],
  ['mobileKnowledge:approveSourceWithTemplateRoute', 'mobileKnowledgeApproveSourceWithTemplateRoute'],
];
const esc = (s: string) => s.replace(/[:.]/g, (m) => '\\' + m);

test('A. handler uses the onboarding service and gates every channel by the right permission', () => {
  assert.ok(handler.includes('MobileKnowledgeSupplierOnboardingService'), 'handler imports/uses the onboarding service');
  for (const [ch] of VIEW) assert.match(handler, new RegExp(`ipcMain\\.handle\\(\\s*'${esc(ch)}'\\s*,\\s*withPermission\\('compatibility\\.view'`), `${ch} must be compatibility.view`);
  for (const [ch] of MANAGE) assert.match(handler, new RegExp(`ipcMain\\.handle\\(\\s*'${esc(ch)}'\\s*,\\s*withPermission\\('compatibility\\.manage'`), `${ch} must be compatibility.manage`);
});

test('B. every channel is wired in preload + ipc.ts and delegates to the service', () => {
  for (const [ch, bridge] of [...VIEW, ...MANAGE]) {
    assert.match(preload, new RegExp(`${bridge}:\\s*\\(input: unknown\\)\\s*=>\\s*ipcRenderer\\.invoke\\('${esc(ch)}'`), `preload must expose ${bridge}`);
    assert.ok(ipc.includes(`${bridge}:`), `ipc.ts must declare ${bridge}`);
    assert.ok(handler.includes('mobileKnowledgeSupplierOnboardingService.'), 'channels delegate to the onboarding service');
  }
});

test('C. approve stamps the actor from the session (renderer cannot spoof)', () => {
  assert.match(handler, /approveWithTemplateRoute\(\{[\s\S]*actorId:\s*session\.user\.id/, 'approve must set actorId from session.user.id');
});

test('D. the onboarding handler block runs no direct SQL and no business/governed/messaging tokens', () => {
  const start = handler.indexOf("'mobileKnowledge:listSourceSuppliers'");
  const end = handler.indexOf("'mobileKnowledge:analyzeSourceAcquisition'");
  assert.ok(start >= 0 && end > start, 'onboarding block must precede the MKI-10B block');
  const block = handler.slice(start, end);
  for (const bad of [
    'db.prepare', 'db.run', 'INSERT INTO', 'UPDATE ', 'DELETE FROM', 'createProduct(', 'updateProduct(', 'adjustStock',
    'updatePrice', 'addToInvoice', 'compatibility_profiles', 'device_profile_links', 'product_profile_links',
    'product_graph_edges', 'approveCompatibility', 'whatsapp', 'campaign', 'telegram',
  ]) assert.ok(!block.includes(bad), `onboarding block must not reference: ${bad}`);
});
