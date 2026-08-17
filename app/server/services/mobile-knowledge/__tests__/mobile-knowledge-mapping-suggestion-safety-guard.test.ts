import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MobileKnowledgeMappingSuggestionService } from '../mobile-knowledge-mapping-suggestion.service.js';

// Phase MKI-15 (Workstream B) guard: the mapping suggestion service is PURE — no DB, no SQL, no filesystem, no
// network, nothing persisted, and it can never suggest a forbidden business target.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const SRC_PATH = 'app/server/services/mobile-knowledge/mobile-knowledge-mapping-suggestion.service.ts';
const src = readFileSync(resolve(ROOT, SRC_PATH), 'utf8');

test('A. source: no DB / SQL / filesystem / network / messaging surface at all', () => {
  for (const bad of [
    'INSERT INTO', 'UPDATE ', 'DELETE FROM', 'CREATE TABLE', 'prepare(', 'database.js', 'SqliteHandle',
    "from 'node:fs'", 'node:https', 'node:http', 'fetch(', 'axios', 'XMLHttpRequest',
    'whatsapp', 'campaign', 'telegram',
  ]) {
    assert.ok(!src.includes(bad), `suggestion service must not contain: ${bad}`);
  }
});

test('B. source: no clock/random dependency (deterministic advisory output)', () => {
  assert.ok(!src.includes('Date.now') && !src.includes('Math.random') && !src.includes('randomUUID'), 'pure deterministic service');
});

test('C. runtime: never suggests a forbidden business mapping target', () => {
  const svc = new MobileKnowledgeMappingSuggestionService();
  const hostile = ['price', 'cost', 'stock', 'qty', 'quantity', 'inventory', 'product_id', 'productid', 'invoice', 'payment', 'cashbox', 'ledger', 'balance', 'السعر', 'الكمية', 'المخزون'];
  const r = svc.suggestHeaderMappings({ headers: hostile });
  const FORBIDDEN = /product_?id|price|cost|stock|qty|quantity|inventory|invoice|payment|cashbox|ledger|balance/i;
  for (const s of r.suggestions) {
    assert.ok(s.classification === 'out_of_scope' || s.classification === 'unmapped', `${s.sourceHeader} must never be mapped`);
    if (s.suggestedTarget) assert.ok(s.suggestedTarget === 'out_of_scope' || !FORBIDDEN.test(s.suggestedTarget), `no forbidden target for ${s.sourceHeader}`);
  }
});

test('D. runtime: every mapped target is a member of the MKI-11A ALLOWED_TARGETS set', () => {
  const onboardingSrc = readFileSync(resolve(ROOT, 'app/server/services/mobile-knowledge/mobile-knowledge-supplier-onboarding.service.ts'), 'utf8');
  const setMatch = onboardingSrc.match(/const ALLOWED_TARGETS = new Set\(\[([\s\S]*?)\]\)/);
  assert.ok(setMatch, 'ALLOWED_TARGETS must exist in the onboarding service');
  const allowed = new Set([...setMatch![1].matchAll(/'([^']+)'/g)].map((m) => m[1]));
  const svc = new MobileKnowledgeMappingSuggestionService();
  const r = svc.suggestHeaderMappings({ headers: ['brand', 'model', 'sku', 'type', 'connector', 'wattage', 'notes', 'price', 'compatibility', 'standard', 'part type'] });
  for (const s of r.suggestions) {
    if (s.suggestedTarget) assert.ok(allowed.has(s.suggestedTarget), `suggested target '${s.suggestedTarget}' must be an allowed MKI-11A target`);
  }
});

test('E. IPC wiring: read-only channel only (compatibility.view), no manage/approve suggestion channel', () => {
  const reg = readFileSync(resolve(ROOT, 'app/electron/ipc/handlers/register-mobile-knowledge.ts'), 'utf8');
  assert.ok(reg.includes("ipcMain.handle('mobileKnowledge:suggestHeaderMappings', withPermission('compatibility.view'"), 'suggest channel must be compatibility.view');
  const preload = readFileSync(resolve(ROOT, 'app/electron/preload.cts'), 'utf8');
  assert.ok(preload.includes('mobileKnowledgeSuggestHeaderMappings:'), 'preload bridge present');
  const types = readFileSync(resolve(ROOT, 'app/shared/types/ipc.ts'), 'utf8');
  assert.ok(types.includes('mobileKnowledgeSuggestHeaderMappings: (input: unknown) => GenericQuery;'), 'ipc type present');
  // The suggestion service must never be handed to a manage-gated persistence call.
  assert.ok(!reg.includes("suggestHeaderMappings', withPermission('compatibility.manage'"), 'no manage-gated suggestion channel');
});
