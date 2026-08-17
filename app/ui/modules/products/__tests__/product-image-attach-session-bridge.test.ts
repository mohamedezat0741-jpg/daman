import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 116B guard: the product image-attach session bridge keeps file paths server-side, returns only safe
// mapping metadata, and attaches the cached files via addProductMedia ONLY after session validation +
// explicit approval. Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from image-attach-session-bridge guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');

const service = read('app/server/services/product-media.service.ts');
const handler = read('app/electron/ipc/handlers/register-catalog.ts');
const preload = read('app/electron/preload.cts');
const types = read('app/shared/types/ipc.ts');

const analyzeMethod = service.slice(service.indexOf('async analyzeImageAttachSession'), service.indexOf('async executeImageAttachSession'));
const execMethod = service.slice(service.indexOf('async executeImageAttachSession'), service.indexOf('async executeImageAttachSession') + 2200);
const execHandler = handler.slice(handler.indexOf("ipcMain.handle('products:execute-image-attach-session'"), handler.indexOf("ipcMain.handle('products:execute-image-attach-session'") + 280);

test('analyze + execute image-attach bridges exist (preload + handler + bridge type)', () => {
  assert.match(preload, /analyzeProductImageAttachSessionFromDialog:[^\n]*products:analyze-image-attach-session/);
  assert.match(preload, /executeProductImageAttachSession:[^\n]*products:execute-image-attach-session/);
  assert.match(handler, /ipcMain\.handle\('products:analyze-image-attach-session'/);
  assert.match(handler, /ipcMain\.handle\('products:execute-image-attach-session'/);
  assert.match(types, /analyzeProductImageAttachSessionFromDialog: \(\) => Promise<QueryResult<ProductImageAttachSessionAnalysisResult>>/);
  assert.match(types, /executeProductImageAttachSession: \(imageAttachSessionId: string, approvedMappingIds: string\[\]\) => Promise<QueryResult<ProductImageAttachSessionExecuteResult>>/);
});

test('analyze opens the picker; execute opens NO picker', () => {
  const analyzeHandler = handler.slice(handler.indexOf("ipcMain.handle('products:analyze-image-attach-session'"), handler.indexOf("ipcMain.handle('products:execute-image-attach-session'"));
  assert.match(analyzeHandler, /showOpenDialog/, 'analyze must open the picker');
  assert.doesNotMatch(execHandler, /showOpenDialog|dialog\./, 'execute handler must not open a picker');
  assert.doesNotMatch(execMethod, /showOpenDialog/, 'execute method must not open a picker');
});

test('renderer result carries NO file paths (safe metadata only)', () => {
  // the shared mapping + analysis types must not expose any path
  const t = types.slice(types.indexOf('interface ProductImageAttachMapping'), types.indexOf('ProductImageAttachSessionAnalysisResult'));
  assert.doesNotMatch(t, /filePath|absolutePath|\bpath\b/i, 'renderer mapping type must not carry paths');
  // analyze return maps to safe fields only — no filePath in the returned object
  const ret = analyzeMethod.slice(analyzeMethod.indexOf('return {'));
  assert.doesNotMatch(ret, /filePath/, 'analyze must not return file paths');
  assert.ok(ret.includes('imageAttachSessionId') && ret.includes('expiresAt') && ret.includes('mappings'), 'analyze returns id/mappings/expiry');
});

test('session stores paths server-side; execute takes session id + approved ids only (no assetPaths from renderer)', () => {
  assert.match(service, /interface ProductImageAttachMappingRecord[\s\S]*?filePath: string/, 'server record holds filePath');
  assert.match(execHandler, /executeImageAttachSession\(input\.imageAttachSessionId, input\.approvedMappingIds/, 'execute uses session id + approved ids');
  assert.doesNotMatch(execHandler, /assetPaths/, 'execute handler must not accept assetPaths from renderer');
  assert.doesNotMatch(preload, /executeProductImageAttachSession[^\n]*assetPaths/, 'preload must not pass assetPaths');
});

test('execute blocks expired/consumed/missing-session, skips non-matched, and calls addProductMedia after validation', () => {
  for (const r of ['session_not_found', 'session_consumed', 'session_expired']) assert.ok(execMethod.includes(r), `missing block reason: ${r}`);
  // only matched rows with a productId attach
  assert.match(execMethod, /mapping\.status !== 'matched' \|\| !mapping\.productId/, 'only matched rows attach');
  // addProductMedia is called inside execute (the only mutation path), after the guards
  const guardIdx = execMethod.indexOf("mapping.status !== 'matched'");
  const callIdx = execMethod.indexOf('this.addProductMedia(');
  assert.ok(guardIdx !== -1 && callIdx !== -1 && guardIdx < callIdx, 'addProductMedia must follow the per-mapping guard');
  assert.match(execMethod, /fs\.existsSync\(mapping\.filePath\)/, 'must re-check the cached file exists');
});

test('analyze enforces extension + size + max-images before matching to matched', () => {
  assert.match(analyzeMethod, /IMAGE_EXTENSIONS\.has\(extension\)/);
  assert.match(analyzeMethod, /IMAGE_ATTACH_MAX_BYTES/);
  assert.match(analyzeMethod, /getCounts\([^)]*\)\.imagesCount >= MAX_IMAGES/);
  assert.match(analyzeMethod, /'max_images_reached'/);
});

test('no picker-on-execute / no DB outside addProductMedia / no unrelated mutations / no timers in the session code', () => {
  const region = service.slice(service.indexOf('analyzeImageAttachSession'), service.indexOf('async executeImageAttachSession') + 2200);
  assert.doesNotMatch(region, /setInterval|setTimeout|requestAnimationFrame/, 'no background timer');
  assert.doesNotMatch(region, /INSERT INTO|UPDATE\s+\w+\s+SET|DELETE FROM/, 'no direct DB writes (only addProductMedia mutates)');
  assert.doesNotMatch(region, /createSale|checkout|queueMessage|sendMessage|followup:create|cashboxService|addCustomerPayment/i, 'no unrelated mutations');
  assert.doesNotMatch(region, /createObjectURL/, 'no object URLs');
});
