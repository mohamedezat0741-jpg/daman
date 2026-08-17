import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-4C guard: Mobile Knowledge importer IPC/preload bridge safety. NON-EXECUTING, source-text only.
// Proves the three channels are permission-gated, delegate to the service, run no SQL, stamp the actor from the
// session (renderer cannot spoof), are declared in the contract + preload, are NOT consumed by any UI yet, and
// carry no network / queue / scheduler / startup footprint.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found from mobile-knowledge-ipc-safety-guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');

const HANDLER = 'app/electron/ipc/handlers/register-mobile-knowledge.ts';
const REGISTER = 'app/electron/ipc/register.ts';
const PRELOAD = 'app/electron/preload.cts';
const IPC = 'app/shared/types/ipc.ts';
const PERMS = 'app/shared/auth/permission-registry.ts';
const handler = read(HANDLER);

const CHANNELS = ['mobileKnowledge:analyzeImportSession', 'mobileKnowledge:approveImportSession', 'mobileKnowledge:rejectImportSession'];
const BRIDGES = ['mobileKnowledgeAnalyzeImportSession', 'mobileKnowledgeApproveImportSession', 'mobileKnowledgeRejectImportSession'];

test('A. all three importer channels are permission-gated by compatibility.manage', () => {
  for (const ch of CHANNELS) {
    const re = new RegExp(`ipcMain\\.handle\\(\\s*'${ch.replace(/[:.]/g, (m) => '\\' + m)}'\\s*,\\s*withPermission\\('compatibility\\.manage'`);
    assert.match(handler, re, `${ch} must be gated by withPermission('compatibility.manage')`);
  }
  // compatibility.manage must be a real, registered permission.
  assert.match(read(PERMS), /code:\s*'compatibility\.manage'/, 'compatibility.manage must exist in the permission registry');
});

test('B. handlers delegate to MobileKnowledgeImportService and run NO direct SQL', () => {
  assert.ok(handler.includes('mobileKnowledgeImportService.analyzeImportSession'), 'analyze must delegate to the service');
  assert.ok(handler.includes('mobileKnowledgeImportService.approveImportSession'), 'approve must delegate to the service');
  assert.ok(handler.includes('mobileKnowledgeImportService.rejectImportSession'), 'reject must delegate to the service');
  for (const sql of ['db.prepare', 'db.run', 'INSERT INTO', 'UPDATE ', 'DELETE FROM']) {
    assert.ok(!handler.includes(sql), `handler must not run direct SQL: ${sql}`);
  }
});

test('C. approve stamps the actor from the authenticated session (renderer cannot spoof)', () => {
  assert.match(handler, /approveImportSession\(\{[\s\S]*actorUserId:\s*session\.user\.id/, 'approve must set actorUserId from session.user.id');
});

test('D. bridge is wired: register.ts calls it, preload exposes it, ipc.ts declares it', () => {
  assert.match(read(REGISTER), /registerMobileKnowledgeHandlers\(ipcContext,\s*helpers\)/, 'register.ts must invoke the handler registrar');
  const preload = read(PRELOAD);
  const ipc = read(IPC);
  for (let i = 0; i < BRIDGES.length; i += 1) {
    assert.match(preload, new RegExp(`${BRIDGES[i]}:\\s*\\(input: unknown\\)\\s*=>\\s*ipcRenderer\\.invoke\\('${CHANNELS[i].replace(/[:.]/g, (m) => '\\' + m)}'`), `preload must expose ${BRIDGES[i]} -> ${CHANNELS[i]}`);
    assert.ok(ipc.includes(`${BRIDGES[i]}:`), `ipc.ts must declare ${BRIDGES[i]}`);
  }
});

test('D2. MKI-5B read-only search channels are gated by compatibility.view, delegate to the search service, wired', () => {
  const searchChannels = ['mobileKnowledge:searchDevices', 'mobileKnowledge:getDeviceProfile', 'mobileKnowledge:suggestSimilarDevices'];
  const searchBridges = ['mobileKnowledgeSearchDevices', 'mobileKnowledgeGetDeviceProfile', 'mobileKnowledgeSuggestSimilarDevices'];
  const searchMethods = ['searchDevices', 'getDeviceProfile', 'suggestSimilarDevices'];
  assert.match(read(PERMS), /code:\s*'compatibility\.view'/, 'compatibility.view must exist in the permission registry');
  for (let i = 0; i < searchChannels.length; i += 1) {
    const re = new RegExp(`ipcMain\\.handle\\(\\s*'${searchChannels[i].replace(/[:.]/g, (m) => '\\' + m)}'\\s*,\\s*withPermission\\('compatibility\\.view'`);
    assert.match(handler, re, `${searchChannels[i]} must be gated by withPermission('compatibility.view')`);
    assert.ok(handler.includes(`mobileKnowledgeSearchService.${searchMethods[i]}`), `${searchChannels[i]} must delegate to the search service`);
    const preload = read(PRELOAD);
    assert.match(preload, new RegExp(`${searchBridges[i]}:\\s*\\(input: unknown\\)\\s*=>\\s*ipcRenderer\\.invoke\\('${searchChannels[i].replace(/[:.]/g, (m) => '\\' + m)}'`), `preload must expose ${searchBridges[i]}`);
    assert.ok(read(IPC).includes(`${searchBridges[i]}:`), `ipc.ts must declare ${searchBridges[i]}`);
  }
  // The search bridge is READ-ONLY: no direct SQL / product mutation in the handler file. Precise `createProduct(`
  // (not bare "createProduct") so it does not match the MKI-6C createProductProfileLink link handler.
  for (const write of ['db.prepare', 'db.run', 'INSERT INTO', 'UPDATE ', 'DELETE FROM', 'createProduct(', 'updateProduct(', 'adjustStock', 'updatePrice']) {
    assert.ok(!handler.includes(write), `search bridge handler must not mutate: ${write}`);
  }
});

test('D3. MKI-6C product-link channels: read gated by products.view, mutating by products.edit, delegate to the link service', () => {
  assert.match(read(PERMS), /code:\s*'products\.view'/, 'products.view must exist in the permission registry');
  assert.match(read(PERMS), /code:\s*'products\.edit'/, 'products.edit must exist in the permission registry');
  const linkChannels: Array<[string, string, string, string]> = [
    // channel, permission, service method, preload bridge
    ['mobileKnowledge:previewProductProfileLink', 'products.view', 'previewProductProfileLink', 'mobileKnowledgePreviewProductProfileLink'],
    ['mobileKnowledge:createProductProfileLink', 'products.edit', 'createProductProfileLink', 'mobileKnowledgeCreateProductProfileLink'],
    ['mobileKnowledge:removeProductProfileLink', 'products.edit', 'removeProductProfileLink', 'mobileKnowledgeRemoveProductProfileLink'],
    ['mobileKnowledge:listProductProfileLinks', 'products.view', 'listProductProfileLinks', 'mobileKnowledgeListProductProfileLinks'],
    ['mobileKnowledge:listProfileLinkedProducts', 'products.view', 'listProfileLinkedProducts', 'mobileKnowledgeListProfileLinkedProducts'],
  ];
  const preload = read(PRELOAD);
  const ipc = read(IPC);
  for (const [channel, perm, method, bridge] of linkChannels) {
    const re = new RegExp(`ipcMain\\.handle\\(\\s*'${channel.replace(/[:.]/g, (m) => '\\' + m)}'\\s*,\\s*withPermission\\('${perm.replace('.', '\\.')}'`);
    assert.match(handler, re, `${channel} must be gated by withPermission('${perm}')`);
    assert.ok(handler.includes(`mobileKnowledgeProductLinkService.${method}`), `${channel} must delegate to the link service (${method})`);
    assert.match(preload, new RegExp(`${bridge}:\\s*\\(input: unknown\\)\\s*=>\\s*ipcRenderer\\.invoke\\('${channel.replace(/[:.]/g, (m) => '\\' + m)}'`), `preload must expose ${bridge}`);
    assert.ok(ipc.includes(`${bridge}:`), `ipc.ts must declare ${bridge}`);
  }
  // Confirm-gating stays in the service; the handler forwards input and does NOT call product create/update.
  for (const bad of ['db.prepare', 'db.run', 'INSERT INTO', 'UPDATE ', 'DELETE FROM', 'createProduct(', 'updateProduct(', 'masterDataService', 'adjustStock', 'updatePrice', 'products:create', 'products:update']) {
    assert.ok(!handler.includes(bad), `link bridge handler must not mutate products/stock/price: ${bad}`);
  }
});

test('D4. MKI-8F4 compatibility bridge channel is read-only, gated by compatibility.view, delegates to the bridge service', () => {
  const CH = 'mobileKnowledge:getCompatibleAccessories';
  const BRIDGE = 'mobileKnowledgeGetCompatibleAccessories';
  assert.match(handler, new RegExp(`ipcMain\\.handle\\(\\s*'${CH.replace(/[:.]/g, (m) => '\\' + m)}'\\s*,\\s*withPermission\\('compatibility\\.view'`), 'channel must be gated by compatibility.view');
  assert.match(read(PRELOAD), new RegExp(`${BRIDGE}:\\s*\\(input: unknown\\)\\s*=>\\s*ipcRenderer\\.invoke\\('${CH.replace(/[:.]/g, (m) => '\\' + m)}'`), 'preload must expose the bridge');
  assert.ok(read(IPC).includes(`${BRIDGE}:`), 'ipc.ts must declare the bridge');

  // Scope forbidden-token checks to THIS channel's handler block (the file also hosts the MKI-6C link writers).
  const start = handler.indexOf(`'${CH}'`);
  assert.ok(start >= 0, 'compat channel must exist');
  const block = handler.slice(start);
  assert.ok(block.includes('getCompatibleAccessoriesForMobileProfile'), 'must delegate to the mobile-profile read method');
  assert.ok(block.includes('getCompatibleAccessoriesForDeviceModel'), 'must delegate to the device-model read method');
  assert.ok(block.includes('requires mobileProfileId or deviceModelId'), 'must require at least one identifier');
  for (const bad of [
    'db.prepare', 'db.run', 'INSERT INTO', 'UPDATE ', 'DELETE FROM',
    'createProduct(', 'updateProduct(', 'adjustStock', 'updatePrice', 'createProductProfileLink', 'removeProductProfileLink',
    'mobile_accessory_compatibility', 'product_mobile_profile_links',
    'approveCompatibility', 'createCompatibility', 'updateCompatibility', 'importCompatibility',
    'whatsapp', 'campaign', 'telegram',
  ]) {
    assert.ok(!block.includes(bad), `compat bridge channel must not reference: ${bad}`);
  }
  for (const forbiddenChannel of ['mobileKnowledge:createCompatibility', 'mobileKnowledge:updateCompatibility', 'mobileKnowledge:approveCompatibility', 'mobileKnowledge:deleteCompatibility']) {
    assert.ok(!handler.includes(forbiddenChannel), `no mutating compatibility channel allowed: ${forbiddenChannel}`);
  }
});

test('D5. MKI-9F accessory matching channels are read-only, gated by compatibility.view, delegate to the matching service', () => {
  const matchChannels: Array<[string, string, string]> = [
    // channel, service method, preload bridge
    ['mobileKnowledge:getAccessoryMatches', 'getAccessoryMatchesForMobileProfile', 'mobileKnowledgeGetAccessoryMatches'],
    ['mobileKnowledge:getAccessoryMatchingSummary', 'getAccessoryMatchingSummaryForMobileProfile', 'mobileKnowledgeGetAccessoryMatchingSummary'],
    ['mobileKnowledge:explainAccessoryMatch', 'explainAccessoryMatch', 'mobileKnowledgeExplainAccessoryMatch'],
  ];
  const preload = read(PRELOAD);
  const ipc = read(IPC);
  // register-mobile-knowledge imports and uses the MKI-9E service.
  assert.ok(handler.includes('MobileKnowledgeAccessoryMatchingService'), 'handler must import/use MobileKnowledgeAccessoryMatchingService');

  for (const [channel, method, bridge] of matchChannels) {
    const re = new RegExp(`ipcMain\\.handle\\(\\s*'${channel.replace(/[:.]/g, (m) => '\\' + m)}'\\s*,\\s*withPermission\\('compatibility\\.view'`);
    assert.match(handler, re, `${channel} must be gated by withPermission('compatibility.view')`);
    assert.ok(handler.includes(`mobileKnowledgeAccessoryMatchingService.${method}`), `${channel} must delegate to the matching service (${method})`);
    assert.match(preload, new RegExp(`${bridge}:\\s*\\(input: unknown\\)\\s*=>\\s*ipcRenderer\\.invoke\\('${channel.replace(/[:.]/g, (m) => '\\' + m)}'`), `preload must expose ${bridge}`);
    assert.ok(ipc.includes(`${bridge}:`), `ipc.ts must declare ${bridge}`);
    // Channel names are read-only verbs only.
    assert.doesNotMatch(channel, /approve|create|update|delete|import|send|queue|addToInvoice|remove/i, `${channel} must be a read-only channel name`);
  }

  // Every matching handler validates a non-empty mobileDeviceProfileId before delegating.
  const validations = [...handler.matchAll(/requires a non-empty mobileDeviceProfileId/g)];
  assert.equal(validations.length, matchChannels.length, 'each matching channel must validate a non-empty mobileDeviceProfileId');

  // Scope forbidden-token checks to the matching section (the file also hosts importer + product-link writers).
  const start = handler.indexOf("'mobileKnowledge:getAccessoryMatches'");
  assert.ok(start >= 0, 'matching section must exist');
  const block = handler.slice(start);
  for (const bad of [
    'db.prepare', 'db.run', 'INSERT INTO', 'UPDATE ', 'DELETE FROM',
    'analyzeImportSession', 'approveImportSession', 'rejectImportSession', 'ImportService',
    'createProduct(', 'updateProduct(', 'adjustStock', 'updatePrice',
    'createProductProfileLink', 'removeProductProfileLink', 'addToInvoice',
    'approveCompatibility', 'createCompatibility', 'updateCompatibility', 'importCompatibility',
    'whatsapp', 'campaign', 'telegram', 'processQueue',
  ]) {
    assert.ok(!block.includes(bad), `matching bridge section must not reference: ${bad}`);
  }
  // No mutating matching channels may be registered.
  for (const forbiddenChannel of ['mobileKnowledge:approveAccessoryMatch', 'mobileKnowledge:createAccessoryMatch', 'mobileKnowledge:updateAccessoryMatch', 'mobileKnowledge:importAccessoryMatch']) {
    assert.ok(!handler.includes(forbiddenChannel), `no mutating matching channel allowed: ${forbiddenChannel}`);
  }
});

test('E. no network / queue / scheduler / startup footprint in the handler', () => {
  assert.doesNotMatch(handler, /\bfetch\s*\(|\baxios\b|https?:\/\/|api\.telegram|XMLHttpRequest/i, 'no network in the bridge handler');
  for (const bad of ['setInterval(', 'setTimeout(', 'app.whenReady', 'processQueue', 'runDueJobs', 'CronCreate', 'registerCron']) {
    assert.ok(!handler.includes(bad), `handler must not carry queue/scheduler/startup logic: ${bad}`);
  }
});

test('F. only the dedicated mobile-knowledge UI module may consume the bridge (no other UI integration)', () => {
  // MKI-4D adds the importer page. The bridge may be consumed ONLY from app/ui/modules/mobile-knowledge/**;
  // no other UI module (POS, products, marketing, …) may reference it.
  const offenders: string[] = [];
  const walk = (rel: string) => {
    for (const entry of readdirSync(resolve(ROOT, rel), { withFileTypes: true })) {
      const childRel = `${rel}/${entry.name}`;
      if (entry.isDirectory()) { if (entry.name !== 'node_modules') walk(childRel); }
      else if (/\.(ts|tsx)$/.test(entry.name)) {
        if (childRel.includes('app/ui/modules/mobile-knowledge/')) continue; // sanctioned importer module
        if (read(childRel).includes('mobileKnowledge')) offenders.push(childRel);
      }
    }
  };
  walk('app/ui');
  assert.deepEqual(offenders, [], `only the mobile-knowledge module may consume the bridge; found elsewhere: ${offenders.join(', ')}`);
});
