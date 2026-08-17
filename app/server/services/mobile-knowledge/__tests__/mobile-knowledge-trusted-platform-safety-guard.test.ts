import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16A safety guard (static): write ownership of the mk_* tables, no network/Ollama in 16A services, the
// audit helper is insert-only, migration 124 stays additive, and nothing in the foundation touches business
// tables or the ollama gateway.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const BASE = 'app/server/services/mobile-knowledge';
const sources = read(`${BASE}/mobile-knowledge-trusted-source.service.ts`);
const jobs = read(`${BASE}/mobile-knowledge-acquisition-job.service.ts`);
const audit = read(`${BASE}/mobile-knowledge-knowledge-audit.ts`);
const evidence = read(`${BASE}/mobile-knowledge-evidence.ts`);
const registry = read(`${BASE}/mobile-knowledge-field-registry.ts`);
const handler = read('app/electron/ipc/handlers/register-mobile-knowledge.ts');
const all = [sources, jobs, audit, evidence, registry].join('\n');

test('A. write ownership: each mk_* table is written ONLY by its owning service', () => {
  // SQL keywords in code are uppercase — case-sensitive matching keeps prose comments out of the scan.
  // sources service writes only mk_trusted_sources (+ audit via helper)
  for (const m of sources.matchAll(/(?:INSERT INTO|UPDATE|DELETE FROM)\s+(\w+)/g)) {
    assert.ok(['mk_trusted_sources'].includes(m[1]), `sources service writes foreign table: ${m[1]}`);
  }
  // jobs service writes only jobs + raw documents (+ audit via helper)
  for (const m of jobs.matchAll(/(?:INSERT INTO|UPDATE|DELETE FROM)\s+(\w+)/g)) {
    assert.ok(['mk_acquisition_jobs', 'mk_raw_documents'].includes(m[1]), `jobs service writes foreign table: ${m[1]}`);
  }
  // audit helper writes only the audit table, and ONLY via INSERT
  for (const m of audit.matchAll(/(?:INSERT INTO|UPDATE|DELETE FROM)\s+(\w+)/g)) {
    assert.equal(m[1], 'mk_knowledge_audit_events', 'audit helper touches only its table');
  }
  assert.ok(!/UPDATE\s+mk_knowledge_audit_events|DELETE\s+FROM\s+mk_knowledge_audit_events/i.test(all), 'nobody updates/deletes audit rows');
  // 16A: nobody writes claims/conflicts/provenance/embeddings yet
  for (const t of ['mk_extracted_claims', 'mk_claim_conflicts', 'mk_fact_provenance', 'mk_embeddings']) {
    assert.ok(!new RegExp(`(INSERT INTO|UPDATE|DELETE FROM)\\s+${t}`, 'i').test(all), `16A must not write ${t}`);
  }
});

test('B. no delete surface for sources or documents anywhere in 16A', () => {
  assert.ok(!/DELETE\s+FROM\s+mk_trusted_sources/i.test(all), 'no SQL delete for sources');
  assert.ok(!/DELETE\s+FROM\s+mk_raw_documents/i.test(all), 'no SQL delete for documents');
  assert.ok(!handler.includes('deleteTrustedSource') && !handler.includes('deleteDocument') && !handler.includes('purgeDocument'), 'no delete/purge-execute channel');
});

test('C. no network, no Ollama, no business surface in the foundation', () => {
  assert.doesNotMatch(all, /\bfetch\s*\(|axios|XMLHttpRequest|node:https?|WebSocket/i, 'no network');
  // mentioning Ollama in comments is fine — invoking it is not: no gateway import/call tokens anywhere in 16A
  assert.doesNotMatch(all, /ollama-gateway|OllamaGateway|generateStructured|\/api\/generate|11434/i, '16A never invokes Ollama');
  for (const bad of ['products', 'sales', 'purchase', 'cashbox', 'ledger', 'whatsapp', 'campaign', 'telegram', 'compatibility_profiles', 'device_profile_links']) {
    assert.ok(!new RegExp(`(INSERT INTO|UPDATE|DELETE FROM)\\s+${bad}`, 'i').test(all), `no business write: ${bad}`);
  }
  assert.doesNotMatch(evidence + registry, /database|SqliteHandle|prepare\(/, 'evidence + registry are PURE (no DB)');
});

test('D. IPC gating: reads are compatibility.view, writes are compatibility.manage with session actor', () => {
  const esc = (s: string) => s.replace(/[:.]/g, (m) => '\\' + m);
  for (const ch of ['mobileKnowledge:listTrustedSources', 'mobileKnowledge:getTrustedSource', 'mobileKnowledge:listAcquisitionJobs', 'mobileKnowledge:getAcquisitionJob', 'mobileKnowledge:getRawDocument', 'mobileKnowledge:evaluateDocumentPurge', 'mobileKnowledge:listKnowledgeAuditEvents']) {
    assert.match(handler, new RegExp(`ipcMain\\.handle\\(\\s*'${esc(ch)}'\\s*,\\s*withPermission\\('compatibility\\.view'`), `${ch} must be view`);
  }
  for (const ch of ['mobileKnowledge:createTrustedSource', 'mobileKnowledge:updateTrustedSource', 'mobileKnowledge:setTrustedSourceActive', 'mobileKnowledge:createAcquisitionJob', 'mobileKnowledge:captureAcquisitionDocument', 'mobileKnowledge:closeAcquisitionJob', 'mobileKnowledge:markDocumentPurgeable']) {
    assert.match(handler, new RegExp(`ipcMain\\.handle\\(\\s*'${esc(ch)}'\\s*,\\s*withPermission\\('compatibility\\.manage'`), `${ch} must be manage`);
  }
  const block = handler.slice(handler.indexOf("'mobileKnowledge:listTrustedSources'"), handler.indexOf("'mobileKnowledge:getSupplierQualityDashboard'"));
  assert.ok((block.match(/actorId:\s*session\.user\.id/g) ?? []).length >= 7, 'every manage write stamps the actor from the session');
});

test('E. migration 124 is additive and MKI-16 events never land on the template audit table', () => {
  const mig = read('app/server/db/migrations/124_mobile_knowledge_trusted_platform.sql');
  assert.doesNotMatch(mig, /ALTER\s+TABLE|DROP\s+TABLE/i);
  assert.ok(!all.includes('mobile_knowledge_source_template_audit'), 'MKI-16 services never write the MKI-11A audit table');
});
