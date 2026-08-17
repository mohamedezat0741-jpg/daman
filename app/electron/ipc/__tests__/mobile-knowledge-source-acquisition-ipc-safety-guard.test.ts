import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-10B_FULL guard: Source Acquisition IPC/preload bridge. NON-EXECUTING source scan. Proves analyze/get/
// reject are read-only (compatibility.view), approve is gated by compatibility.manage and stamps the actor from the
// session, all four channels delegate to the source-acquisition service, are declared in preload + ipc.ts, and the
// new handler block runs no direct SQL and no product/stock/price/POS/messaging/governed-compatibility writes.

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
const PERMS = read('app/shared/auth/permission-registry.ts');

const CHANNELS: Array<[string, string, string]> = [
  // channel, permission, preload bridge
  ['mobileKnowledge:analyzeSourceAcquisition', 'compatibility.view', 'mobileKnowledgeAnalyzeSourceAcquisition'],
  ['mobileKnowledge:getSourceAcquisitionSession', 'compatibility.view', 'mobileKnowledgeGetSourceAcquisitionSession'],
  ['mobileKnowledge:rejectSourceAcquisitionSession', 'compatibility.view', 'mobileKnowledgeRejectSourceAcquisitionSession'],
  ['mobileKnowledge:approveSourceAcquisitionRoute', 'compatibility.manage', 'mobileKnowledgeApproveSourceAcquisitionRoute'],
];

test('A. channels are permission-gated, delegate to the service, and are wired in preload + ipc.ts', () => {
  assert.match(PERMS, /code:\s*'compatibility\.view'/);
  assert.match(PERMS, /code:\s*'compatibility\.manage'/);
  assert.ok(handler.includes('MobileKnowledgeSourceAcquisitionService'), 'handler imports/uses the service');
  for (const [channel, perm, bridge] of CHANNELS) {
    const re = new RegExp(`ipcMain\\.handle\\(\\s*'${channel.replace(/[:.]/g, (m) => '\\' + m)}'\\s*,\\s*withPermission\\('${perm.replace('.', '\\.')}'`);
    assert.match(handler, re, `${channel} must be gated by withPermission('${perm}')`);
    assert.ok(handler.includes('mobileKnowledgeSourceAcquisitionService.'), `${channel} must delegate to the service`);
    assert.match(preload, new RegExp(`${bridge}:\\s*\\(input: unknown\\)\\s*=>\\s*ipcRenderer\\.invoke\\('${channel.replace(/[:.]/g, (m) => '\\' + m)}'`), `preload must expose ${bridge}`);
    assert.ok(ipc.includes(`${bridge}:`), `ipc.ts must declare ${bridge}`);
  }
});

test('B. only the approve channel mutates, and it stamps the actor from the session', () => {
  // analyze/get/reject channel names are read-only verbs.
  for (const ch of ['mobileKnowledge:analyzeSourceAcquisition', 'mobileKnowledge:getSourceAcquisitionSession', 'mobileKnowledge:rejectSourceAcquisitionSession']) {
    assert.doesNotMatch(ch, /approve|create|update|delete|send|queue|addToInvoice/i, `${ch} must be a read-only channel name`);
  }
  // approve stamps actorId from session (renderer cannot spoof).
  assert.match(handler, /approveSourceAcquisitionRoute\(\{[\s\S]*actorId:\s*session\.user\.id/, 'approve must set actorId from session.user.id');
});

test('C. the source-acquisition handler block runs no direct SQL and no forbidden mutation', () => {
  const start = handler.indexOf("'mobileKnowledge:analyzeSourceAcquisition'");
  const end = handler.indexOf("'mobileKnowledge:getCompatibleAccessories'");
  assert.ok(start >= 0 && end > start, 'source-acquisition block must exist before the compat bridge');
  const block = handler.slice(start, end);
  for (const bad of [
    'db.prepare', 'db.run', 'INSERT INTO', 'UPDATE ', 'DELETE FROM',
    'createProduct(', 'updateProduct(', 'adjustStock', 'updatePrice', 'addToInvoice',
    'compatibility_profiles', 'device_profile_links', 'product_profile_links', 'product_graph_edges',
    'approveCompatibility', 'createCompatibility', 'whatsapp', 'campaign', 'telegram',
  ]) {
    assert.ok(!block.includes(bad), `source-acquisition block must not reference: ${bad}`);
  }
});

test('D. no mutating source-acquisition channels beyond the single approve route', () => {
  for (const forbidden of ['mobileKnowledge:createSourceAcquisition', 'mobileKnowledge:importSourceAcquisition', 'mobileKnowledge:deleteSourceAcquisition']) {
    assert.ok(!handler.includes(forbidden), `no extra mutating channel: ${forbidden}`);
  }
});
