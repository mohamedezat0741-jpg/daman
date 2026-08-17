import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16B safety guard (static): Ollama is extractor ONLY — no fact writes, no SQL from model output, no table/
// column selection, no approve/publish/conflict surface, no external network, no model pull, no process spawn,
// no tool calling, no migration 125, no embeddings generation. Write ownership of mk_extracted_claims belongs to
// the extraction service alone; job transitions go through the jobs-table owner.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const extraction = read('app/server/services/mobile-knowledge/mobile-knowledge-claim-extraction.service.ts');
const contract = read('app/server/services/mobile-knowledge/mobile-knowledge-extraction-contract.ts');
const gateway = read('app/server/services/ai/ollama-gateway.service.ts');
const jobsSvc = read('app/server/services/mobile-knowledge/mobile-knowledge-acquisition-job.service.ts');
const handler = read('app/electron/ipc/handlers/register-mobile-knowledge.ts');
const safety = read('app/server/services/ai/ai-safety.service.ts');
const all = [extraction, contract, gateway, handler].join('\n');

test('A. write ownership: mk_extracted_claims is written ONLY by the extraction service; jobs only via their owner', () => {
  for (const m of extraction.matchAll(/(?:INSERT OR IGNORE INTO|INSERT INTO|UPDATE|DELETE FROM)\s+(\w+)/g)) {
    assert.ok(['mk_extracted_claims'].includes(m[1]), `extraction service writes foreign table: ${m[1]}`);
  }
  assert.ok(extraction.includes('this.jobs.beginExtraction') && extraction.includes('this.jobs.completeExtraction') && extraction.includes('this.jobs.failAcquisitionJob'), 'job transitions go through the jobs-table owner');
  assert.ok(jobsSvc.includes("['captured', 'extracted'], 'extracting'") && jobsSvc.includes("['extracting'], 'extracted'"), 'legal transitions encoded in the owner');
  // 16B still writes NOTHING to conflicts/provenance/embeddings/facts
  for (const t of ['mk_claim_conflicts', 'mk_fact_provenance', 'mk_embeddings', 'mobile_device_accessory_requirements', 'mobile_device_profiles']) {
    assert.ok(!new RegExp(`(INSERT INTO|UPDATE|DELETE FROM)\\s+${t}`, 'i').test(extraction), `16B must not write ${t}`);
  }
});

test('B. Ollama can never pick a table/column or emit executable anything', () => {
  assert.ok(!/tableName|columnName|targetTable/i.test(contract), 'contract carries no table/column concepts');
  assert.ok(contract.includes('Never return commands, SQL or file paths'), 'prompt forbids executable output');
  assert.ok(contract.includes('.strict()'), 'schema is closed — no arbitrary keys/nesting');
  assert.ok(!/eval\(|new Function|child_process|spawn|execSync/.test(all), 'no exec/eval/process spawn anywhere');
  assert.ok(!/tool_call|function_call|tools:/.test(gateway), 'no tool calling in the gateway');
});

test('C. localhost-only engine; no model pull/download; no external network', () => {
  assert.ok(gateway.includes('export function assertLocalBaseUrl'), 'local base url guard exists');
  assert.ok(gateway.includes("new Set(['localhost', '127.0.0.1', '::1', '[::1]'])"), 'allowed hosts are the local family only');
  assert.ok(!/api\/pull|pullModel|downloadModel/i.test(all), 'no model pull/download');
  assert.ok(!/https?:\/\/(?!localhost|127\.0\.0\.1|\[::1\])[a-z0-9.-]+/i.test(contract + extraction), 'no external URLs in 16B code');
});

test('D. retry policy encoded: one retry for parse/schema only; hard categories never retry', () => {
  assert.ok(gateway.includes('ONE retry on JSON parse failure') && gateway.includes('ONE retry on schema validation failure'), 'parse/schema retry documented in code');
  assert.ok(gateway.includes('transport failures NEVER retry'), 'no-retry rule for transport');
  for (const cat of ['timeout', 'aborted', 'connection', 'non_local_base_url', 'blocked', 'unavailable', 'model_not_available']) {
    assert.ok(gateway.includes(`'${cat}'`), `error category present: ${cat}`);
  }
});

test('E. purposes: extraction allowed; embedding type exists but is NOT allowed (deferred to 16D)', () => {
  assert.ok(safety.includes("'mobile_knowledge_extraction'"), 'extraction purpose allowed');
  assert.ok(safety.includes("'mobile_knowledge_embedding'"), 'embedding purpose declared as a deferred type');
  const allowedBlock = safety.slice(safety.indexOf('const ALLOWED_PURPOSES'), safety.indexOf(']);', safety.indexOf('const ALLOWED_PURPOSES')));
  assert.ok(!allowedBlock.includes('mobile_knowledge_embedding'), 'embedding purpose NOT in the allow list');
});

test('F. IPC surface: 4 view reads + 2 manage writes; actor from session; NO approve/publish/conflict channel', () => {
  const esc = (s: string) => s.replace(/[:.]/g, (m) => '\\' + m);
  for (const ch of ['mobileKnowledge:getOllamaExtractionHealth', 'mobileKnowledge:listOllamaExtractionModels', 'mobileKnowledge:listDocumentClaims', 'mobileKnowledge:getExtractionSummary']) {
    assert.match(handler, new RegExp(`ipcMain\\.handle\\(\\s*'${esc(ch)}'\\s*,\\s*withPermission\\('compatibility\\.view'`), `${ch} must be view`);
  }
  for (const ch of ['mobileKnowledge:startDocumentExtraction', 'mobileKnowledge:cancelDocumentExtraction']) {
    assert.match(handler, new RegExp(`ipcMain\\.handle\\(\\s*'${esc(ch)}'\\s*,\\s*withPermission\\('compatibility\\.manage'`), `${ch} must be manage`);
  }
  const block = handler.slice(handler.indexOf("'mobileKnowledge:getOllamaExtractionHealth'"));
  assert.ok((block.match(/actorId:\s*session\.user\.id/g) ?? []).length >= 2, 'start/cancel stamp the session actor');
  for (const forbidden of ['approveClaim', 'publishFact', 'resolveConflict', 'approveExtraction', 'setOllamaBaseUrl', 'setExtractionPrompt']) {
    assert.ok(!handler.includes(forbidden), `forbidden channel/concept: ${forbidden}`);
  }
});

test('G. the 16B extraction code paths add NO migration and mutate no schema (16D later added 125 for lifecycle)', () => {
  // the extraction/gateway/contract sources themselves never ALTER/CREATE a table
  assert.ok(!all.includes('ALTER TABLE') && !all.includes('CREATE TABLE'), 'no runtime schema mutation in 16B code');
  // 16B introduced no migration of its own; the only migration after 124 is 16D's additive 125.
  const migrations = readdirSync(resolve(ROOT, 'app/server/db/migrations')).filter((f) => /^\d+_/.test(f)).sort();
  assert.equal(migrations[migrations.length - 1], '126_mobile_evidence_requests.sql', '126 (16F-R3 additive evidence requests) is the highest');
});

test('H. degraded contract: the Arabic manual-path message is the canonical one', () => {
  assert.ok(extraction.includes('محرك الذكاء المحلي غير متاح. يمكنك متابعة الالتقاط والمراجعة اليدوية.'), 'canonical Arabic degraded message in the service');
});
