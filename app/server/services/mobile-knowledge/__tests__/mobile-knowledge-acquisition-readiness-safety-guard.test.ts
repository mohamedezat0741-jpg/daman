import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16K guard: the governed local acquisition READINESS + controlled-import PREVIEW service is strictly READ-ONLY.
// NON-EXECUTING, source-text only. Proves: only SELECT queries (no INSERT/UPDATE/DELETE, no live source/job/document/
// claim/provenance creation), reads ONLY from a fixed server-side ALLOWLIST (never a renderer path, never a full-disk
// scan), is bounded (byte/file/row caps + excluded dirs), never writes/downloads/creates files, no network, no Ollama,
// candidate claims live IN MEMORY only (publishable=false, candidateOnly=true), deterministic (no time/random),
// bridged VIEW-only from ONE handler, and introduces NO migration 127.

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
const SERVICE = 'app/server/services/mobile-knowledge/mobile-knowledge-acquisition-readiness.service.ts';
const HANDLER = 'app/electron/ipc/handlers/register-mobile-knowledge.ts';
const src = stripComments(read(SERVICE));

test('A. only SELECT queries — no INSERT/UPDATE/DELETE/DDL, no transaction, no exec', () => {
  // every SQL string must be a SELECT; there must be zero mutating verbs
  for (const w of ['INSERT ', 'INSERT\n', 'UPDATE ', 'DELETE FROM', 'REPLACE ', 'CREATE ', 'ALTER ', 'DROP ', 'TRUNCATE']) {
    assert.ok(!src.toUpperCase().includes(w), `no mutating SQL: ${w}`);
  }
  for (const w of ['.run(', '.exec(', 'withTransaction', 'BEGIN', 'COMMIT', 'db.transaction']) {
    assert.ok(!src.includes(w), `no write execution: ${w}`);
  }
  // the only DB entry points are prepared SELECTs
  const prepared = [...src.matchAll(/prepare\(`([^`]*)`\)/g)].map((m) => m[1].trim());
  assert.ok(prepared.length > 0, 'the service does query');
  for (const q of prepared) assert.match(q.toUpperCase(), /^SELECT\b/, `only SELECT: ${q.slice(0, 40)}`);
});

test('B. no live knowledge creation — no source/job/document/claim/provenance writers', () => {
  for (const w of [
    'createTrustedSource', 'createAcquisitionJob', 'captureAcquisitionDocument', 'CaptureAcquisitionDocument',
    'insertRawDocument', 'publishReviewedClaim', 'insertProvenance', 'createClaim', 'createEvidenceRequest',
    'invalidateNumericLegacyRow', 'resolveLegacyDestinationConflict', 'MobileKnowledgeAuditTrail', 'recordAudit',
  ]) assert.ok(!src.includes(w), `no live writer: ${w}`);
  // candidate claims are explicitly in-memory only
  assert.ok(src.includes('candidateOnly: true') && src.includes('publishable: false'), 'candidate claims are candidateOnly + non-publishable');
  assert.ok(src.includes('approvalRequired: true') && src.includes('previewOnly: true'), 'every surface is approval-gated preview-only');
});

test('C. no network, no Ollama execution, no scraping, no downloads', () => {
  // no network transport of any kind
  assert.doesNotMatch(src, /fetch\s*\(|axios|XMLHttpRequest|WebSocket|scrape|https?:\/\/|http\.request|net\.connect|dns\.lookup/i, 'no network transport');
  // `ollamaNeeded` is a READINESS FLAG (never an invocation) — forbid actual Ollama execution / client usage only
  assert.ok(!/from ['"][^'"]*ollama|require\(['"][^'"]*ollama|new Ollama|ollama\.(generate|chat|embeddings|pull|show)/i.test(src), 'no Ollama execution');
});

test('D. bounded server-side ALLOWLIST — never a renderer path, never a full-disk scan', () => {
  assert.match(src, /ALLOWED_DIRS = Object\.freeze\(\['docs\/mobile-knowledge\/source-acquisition-fixtures'\]\)/, 'fixed allowlist dir');
  assert.match(src, /ALLOWED_EXT = new Set\(\['\.csv', '\.txt', '\.json'\]\)/, 'closed extension set');
  assert.match(src, /MAX_FILE_BYTES = 5 \* 1024 \* 1024/, 'byte cap');
  assert.match(src, /MAX_FILES = 100/, 'file cap');
  assert.match(src, /MAX_PREVIEW_ROWS = 50/, 'preview-row cap');
  assert.match(src, /EXCLUDE_DIRS = new Set\(\[[^\]]*'node_modules'[^\]]*'\.git'[^\]]*\]\)/, 'excluded dirs');
  // defence in depth: the resolved path must stay inside the allowlist
  assert.ok(src.includes('ALLOWED_DIRS.some((d) => rel === d || rel.startsWith(`${d}/`))'), 'path-stays-inside-allowlist check');
  // the renderer never supplies a path — only a fileId is accepted
  assert.match(src, /previewKnowledgeAcquisition\(input: \{ fileId\?: string \}\)/, 'preview accepts only fileId, never a path');
  assert.ok(!/input\.(path|filePath|absolutePath|dir)/.test(src), 'no renderer-supplied path parameter');
});

test('E. read-only filesystem: reads local text, never writes/creates/downloads files', () => {
  for (const w of ['writeFile', 'writeFileSync', 'appendFile', 'mkdir', 'rmdir', 'unlink', 'rename', 'createWriteStream', 'chmod', 'copyFile', 'createObjectURL']) {
    assert.ok(!src.includes(w), `no filesystem write: ${w}`);
  }
  for (const w of ['readFileSync', 'readdirSync', 'statSync', 'existsSync']) assert.ok(src.includes(w), `read-only fs used: ${w}`);
});

test('F. deterministic — no time / no randomness (previewId derived from content)', () => {
  assert.doesNotMatch(src, /Date\.now|Math\.random|new Date\(|crypto\.randomUUID|randomBytes/, 'no time/random');
  assert.ok(src.includes("crypto.createHash('sha256')"), 'ids come from content sha256');
});

test('G. three channels are VIEW-only, bridged from ONE handler', () => {
  const handler = read(HANDLER);
  for (const h of readdirSync(resolve(ROOT, 'app/electron/ipc/handlers'))) {
    if (!h.endsWith('.ts') || h === 'register-mobile-knowledge.ts') continue;
    assert.ok(!read(`app/electron/ipc/handlers/${h}`).includes('MobileKnowledgeAcquisitionReadiness'), `only register may bridge it, found in ${h}`);
  }
  for (const ch of ['listLocalKnowledgeFiles', 'previewKnowledgeAcquisition', 'getEvidenceRequestFileMatches']) {
    const line = handler.split('\n').find((l) => l.includes(`mobileKnowledge:${ch}'`));
    assert.ok(line && line.includes("withPermission('compatibility.view'"), `${ch} view-only`);
  }
});

test('H. no migration 127; 126 remains highest', () => {
  const migs = readdirSync(resolve(ROOT, 'app/server/db/migrations')).filter((f) => f.endsWith('.sql')).sort();
  assert.ok(migs[migs.length - 1].startsWith('126_') && !migs.some((m) => m.startsWith('127')), '126 highest, no 127');
});

test('I. service file exists', () => { assert.ok(existsSync(resolve(ROOT, SERVICE)), 'service exists'); });
