import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 115I-1 guard: the shared product-import session bridge links a previewed/approved analysis to its
// EXACT files. Execution reuses the cached session (no new picker), re-validates, and never exposes file
// paths to the renderer. Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from import-session-bridge guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');

const service = read('app/server/services/inventory-io.service.ts');
const handler = read('app/electron/ipc/handlers/register-catalog.ts');
const preload = read('app/electron/preload.cts');
const types = read('app/shared/types/ipc.ts');

const analyzeMethod = service.slice(service.indexOf('async analyzeImportSession'), service.indexOf('async executeImportSession'));
const execMethod = service.slice(service.indexOf('async executeImportSession'), service.indexOf('private async analyzeFiles'));
const execHandler = handler.slice(handler.indexOf("ipcMain.handle('products:import-session'"), handler.indexOf("ipcMain.handle('products:import-session'") + 240);

test('analyze + execute session bridges exist (preload + handler + bridge type)', () => {
  assert.match(preload, /analyzeProductsImportSessionFromDialog:[^\n]*products:analyze-import-session/);
  assert.match(preload, /importProductsFromSession:[^\n]*products:import-session/);
  assert.match(handler, /ipcMain\.handle\('products:analyze-import-session'/);
  assert.match(handler, /ipcMain\.handle\('products:import-session'/);
  assert.match(types, /analyzeProductsImportSessionFromDialog: \(\) => Promise<QueryResult<ProductImportSessionAnalysisResult>>/);
  assert.match(types, /importProductsFromSession: \(importSessionId: string\) => Promise<QueryResult<ProductImportSessionExecuteResult>>/);
});

test('session result exposes NO file paths to the renderer', () => {
  const sharedType = types.slice(types.indexOf('interface ProductImportSessionAnalysis'), types.indexOf('ProductImportSessionAnalysisResult'));
  assert.doesNotMatch(sharedType, /filePath/i, 'shared session type must not carry file paths');
  const ret = analyzeMethod.slice(analyzeMethod.indexOf('return {'));
  assert.ok(ret.includes('importSessionId') && ret.includes('expiresAt'), 'analyze returns id + expiry');
  assert.doesNotMatch(ret, /filePath/i, 'analyze must not return file paths');
});

test('execute session opens NO dialog (reuses cached files)', () => {
  assert.doesNotMatch(execHandler, /showOpenDialog|dialog\./, 'execute handler must not open a picker');
  assert.doesNotMatch(execMethod, /showOpenDialog/, 'execute method must not open a picker');
});

test('execute blocks not-found / consumed / expired / not-ready, and re-analyzes before import', () => {
  for (const reason of ['session_not_found', 'session_consumed', 'session_expired', 'not_ready_to_import', 'recheck_not_ready']) {
    assert.ok(execMethod.includes(reason), `missing block reason: ${reason}`);
  }
  const reIdx = execMethod.indexOf('this.analyzeProductsImportFromFiles');
  const impIdx = execMethod.indexOf('this.importProductsFromFiles');
  assert.ok(reIdx !== -1 && impIdx !== -1 && reIdx < impIdx, 're-analysis call must precede the importProductsFromFiles call');
});

test('session path: no media attach / dialog-executor / direct product mutation / timers / unrelated mutations', () => {
  const both = `${analyzeMethod}\n${execMethod}\n${execHandler}`;
  assert.doesNotMatch(both, /addProductMedia|importProductsFromDialog|createProduct\(|updateProduct\(/, 'no media attach / dialog executor / direct product mutation');
  assert.doesNotMatch(both, /setInterval|requestAnimationFrame/, 'no background timer');
  assert.doesNotMatch(both, /localStorage|indexedDB/i, 'no client persistence');
  assert.doesNotMatch(both, /queueMessage|sendMessage|followup:create|createSale|checkout|addCustomerPayment|adjustLoyalty/i, 'no unrelated mutations');
});

test('TTL is bounded and cleanup is opportunistic (no background interval)', () => {
  assert.match(service, /IMPORT_SESSION_TTL_MS\s*=\s*15 \* 60 \* 1000/);
  assert.match(service, /pruneImportSessions\(/);
  const sessionRegion = service.slice(service.indexOf('IMPORT_SESSION_TTL_MS'), service.indexOf('private async analyzeFiles'));
  assert.doesNotMatch(sessionRegion, /setInterval|setTimeout/, 'no background timer for cleanup');
});
