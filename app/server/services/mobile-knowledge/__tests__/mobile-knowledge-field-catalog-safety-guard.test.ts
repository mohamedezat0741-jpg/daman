import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16J guard: the field catalog + its service are PURE and READ-ONLY. NON-EXECUTING, source-text only. Proves
// the service holds NO DB handle, issues NO SQL, writes NOTHING, introduces NO live fact/schema, never lets an
// arbitrary field exist (closed catalog + closed alias index), is bridged view-only from ONE handler, no migration.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const CATALOG = 'app/server/services/mobile-knowledge/mobile-knowledge-field-catalog.ts';
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-field-catalog.service.ts';
const HANDLER = 'app/electron/ipc/handlers/register-mobile-knowledge.ts';
const catSrc = stripComments(read(CATALOG));
const svcSrc = stripComments(read(SERVICE));

test('A. service is PURE: no DB handle, no SQL, no writes', () => {
  for (const w of ['db.', 'this.db', 'prepare(', 'SELECT', 'INSERT', 'UPDATE ', 'DELETE', '.run(', '.exec(', 'SqliteHandle', 'database.js']) {
    assert.ok(!svcSrc.includes(w), `catalog service must not touch the DB: ${w}`);
  }
});

test('B. no network / Ollama / embeddings / live-fact writers', () => {
  for (const src of [catSrc, svcSrc]) {
    assert.doesNotMatch(src, /ollama|fetch\s*\(|axios|scrape|mk_embeddings|https?:\/\//i, 'no network/Ollama');
    for (const w of ['publishReviewedClaim', 'insertProvenance', 'MobileKnowledgeAuditTrail']) assert.ok(!src.includes(w), `no ${w}`);
  }
});

test('C. closed catalog: 8 groups, closed alias index, readiness flags', () => {
  assert.match(catSrc, /FIELD_GROUPS = Object\.freeze\(\[\s*'identity', 'display', 'performance', 'battery_charging', 'camera', 'connectivity', 'physical', 'accessories'/, 'closed 8-group set');
  assert.match(catSrc, /destinationReady/, 'fields carry destination readiness');
  assert.match(catSrc, /ALIAS_INDEX/, 'a closed alias index resolves keys (never guessed)');
  assert.match(catSrc, /return ALIAS_INDEX\.get\(k\) \?\? null/, 'unknown keys resolve to null');
});

test('D. publishable is derived from the authoritative registry, not asserted arbitrarily', () => {
  assert.match(catSrc, /PUBLISHABLE_FIELDS\.has/, 'publishability comes from the authoritative PUBLISHABLE_FIELDS');
});

test('E. six channels are view-only, bridged from ONE handler', () => {
  const handler = read(HANDLER);
  for (const h of readdirSync(resolve(ROOT, 'app/electron/ipc/handlers'))) {
    if (!h.endsWith('.ts') || h === 'register-mobile-knowledge.ts') continue;
    assert.ok(!read(`app/electron/ipc/handlers/${h}`).includes('MobileKnowledgeFieldCatalog'), `only register may bridge it, found in ${h}`);
  }
  for (const ch of ['getFieldCatalog', 'getFieldGroups', 'getFieldCoverageSummary', 'getCatalogField', 'resolveFieldKey', 'validateCatalogFieldValue']) {
    const line = handler.split('\n').find((l) => l.includes(`mobileKnowledge:${ch}'`));
    assert.ok(line && line.includes("withPermission('compatibility.view'"), `${ch} view-only`);
  }
});

test('F. no migration 127; 126 remains highest', () => {
  const migs = readdirSync(resolve(ROOT, 'app/server/db/migrations')).filter((f) => f.endsWith('.sql')).sort();
  assert.ok(migs[migs.length - 1].startsWith('126_') && !migs.some((m) => m.startsWith('127')), '126 highest, no 127');
});

test('G. files exist', () => { assert.ok(existsSync(resolve(ROOT, CATALOG)) && existsSync(resolve(ROOT, SERVICE)), 'files exist'); });
