import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeAcquisitionReadinessService } from '../mobile-knowledge-acquisition-readiness.service.js';
import { freshDb, T0 } from './mki16c-harness.js';

// MKI-16K service tests: governed local acquisition READINESS + controlled-import PREVIEW. All read-only. Proves
// bounded allowlisted discovery, deterministic SHA/fileId, dedup, supplier-tier ceiling, circular-evidence blocking,
// deterministic CSV parser + ambiguity flags, IN-MEMORY candidate claims, evidence-request matching, deterministic
// previewId, and ZERO database writes across every call.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const FIXTURES = 'docs/mobile-knowledge/source-acquisition-fixtures';
const svc = (db: ReturnType<typeof freshDb>) => new MobileKnowledgeAcquisitionReadinessService({ db: db as unknown as SqliteHandle });
const CSV = 'supplier-accessories-basic.csv';

const tableCount = (db: ReturnType<typeof freshDb>, t: string): number => (db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;
function fileByName(list: ReturnType<MobileKnowledgeAcquisitionReadinessService['listLocalKnowledgeFiles']>, name: string) {
  return list.files.find((f) => f.fileName === name)!;
}
// seed a legacy accessory row whose source_ref names a fixture file (makes that file CIRCULAR evidence)
function seedProfile(db: ReturnType<typeof freshDb>): string {
  const profileId = crypto.randomUUID();
  db.prepare(`INSERT INTO mobile_device_profiles (id, device_model_id, updated_at) VALUES (?, ?, ?)`).run(profileId, crypto.randomUUID(), new Date(T0).toISOString());
  return profileId;
}
function seedLegacyFromFile(db: ReturnType<typeof freshDb>, fileName: string, profileId?: string): { rowId: string; profileId: string } {
  const pid = profileId ?? seedProfile(db);
  const id = crypto.randomUUID(); const iso = new Date(T0).toISOString();
  db.prepare(`INSERT INTO mobile_device_accessory_requirements (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, match_rule, is_required, knowledge_status, confidence_score, source_kind, source_ref, created_at, updated_at)
    VALUES (?, ?, 'charger', 'min_wattage', '25', 'numeric_gte', 1, 'verified', 0.9, 'supplier', ?, ?, ?)`)
    .run(id, pid, `file: ${fileName} | supplier_sku: SKU-CHG-025`, iso, iso);
  return { rowId: id, profileId: pid };
}

test('1. discovery is bounded to the allowlist and returns only allowed extensions', () => {
  const db = freshDb();
  const r = svc(db).listLocalKnowledgeFiles();
  assert.ok(r.ok && r.previewOnly === true, 'preview-only listing');
  assert.ok(r.files.length > 0, 'fixtures discovered');
  for (const f of r.files) {
    assert.ok(['.csv', '.txt', '.json'].includes(f.extension), `allowed extension only: ${f.extension}`);
    assert.ok(f.relativePath.startsWith(`${FIXTURES}/`), `stays inside allowlist: ${f.relativePath}`);
  }
});

test('2. the .html fixture is excluded (closed extension set)', () => {
  assert.ok(existsSync(resolve(ROOT, `${FIXTURES}/saved-html-sample.html`)), 'the html fixture exists on disk');
  const r = svc(freshDb()).listLocalKnowledgeFiles();
  assert.ok(!r.files.some((f) => f.extension === '.html' || f.fileName.endsWith('.html')), 'no .html surfaced');
});

test('3. SHA-256 and fileId are deterministic (fileId from path, sha from bytes)', () => {
  const r = svc(freshDb()).listLocalKnowledgeFiles();
  const f = fileByName(r, CSV);
  const bytes = readFileSync(resolve(ROOT, f.relativePath));
  assert.equal(f.sha256, crypto.createHash('sha256').update(bytes).digest('hex'), 'sha matches bytes');
  const expectedId = crypto.createHash('sha256').update(f.relativePath, 'utf8').digest('hex').slice(0, 16);
  assert.equal(f.fileId, expectedId, 'fileId derived from relative path');
  // stable across a second scan
  assert.equal(fileByName(svc(freshDb()).listLocalKnowledgeFiles(), CSV).fileId, expectedId, 'stable fileId');
});

test('4. dedup: new content vs exact duplicate reuse of an existing raw document', () => {
  const db = freshDb();
  const f = fileByName(svc(db).listLocalKnowledgeFiles(), CSV);
  assert.equal(svc(db).listLocalKnowledgeFiles().files.find((x) => x.fileName === CSV)!.dedup, 'new_content');
  // insert a raw document carrying the SAME content hash -> exact_duplicate + reuse
  const sourceId = crypto.randomUUID(); const jobId = crypto.randomUUID(); const iso = new Date(T0).toISOString();
  db.prepare(`INSERT INTO mk_trusted_sources (id, source_name, source_name_normalized, source_kind, trust_tier, is_active, created_by, created_at, updated_at) VALUES (?, 'V', 'v_dup', 'retailer', 'T2', 1, 'u1', ?, ?)`).run(sourceId, iso, iso);
  db.prepare(`INSERT INTO mk_acquisition_jobs (id, source_id, target_kind, target_ref, mode, status, created_by, created_at, updated_at) VALUES (?, ?, 'device_model', 'x', 'local_file', 'captured', 'u1', ?, ?)`).run(jobId, sourceId, iso, iso);
  const docId = crypto.randomUUID();
  db.prepare(`INSERT INTO mk_raw_documents (id, job_id, source_id, content_text, content_sha256, char_count, region, retrieved_at, capture_mode, parser_version, normalization_version, retention_state, created_at) VALUES (?, ?, ?, 'x', ?, 1, 'global', ?, 'local_file', 'capture-1', 'evnorm-1', 'active', ?)`).run(docId, jobId, sourceId, f.sha256, iso, iso);
  const after = svc(db).listLocalKnowledgeFiles().files.find((x) => x.fileName === CSV)!;
  assert.equal(after.dedup, 'exact_duplicate');
  assert.equal(after.existingRawDocumentId, docId);
  assert.equal(after.decision, 'reuse_existing_document');
});

test('5. source assessment: a supplier fixture is NEVER T0/T1 — T2 supplier ceiling, authority unverified', () => {
  const db = freshDb();
  const p = svc(db).previewKnowledgeAcquisition({ fileId: fileByName(svc(db).listLocalKnowledgeFiles(), CSV).fileId });
  const src = p.preview!.sourceAssessment as Record<string, unknown>;
  assert.equal(src.proposedTrustTier, 'T2');
  assert.equal(src.supplierOnly, true);
  assert.equal(src.authorityVerified, false);
});

test('6. circular evidence: a file that is the import origin of a legacy row is blocked', () => {
  const db = freshDb();
  seedLegacyFromFile(db, CSV);
  const list = svc(db).listLocalKnowledgeFiles();
  const f = list.files.find((x) => x.fileName === CSV)!;
  assert.equal(f.circular, true);
  assert.equal(f.decision, 'blocked_circular_evidence');
  const p = svc(db).previewKnowledgeAcquisition({ fileId: f.fileId });
  const circ = p.preview!.circularEvidenceAssessment as Record<string, unknown>;
  assert.equal(circ.circular, true);
  assert.ok((circ.lineageRowIds as string[]).length >= 1, 'lineage recorded');
  assert.ok((p.preview!.blockers as string[]).includes('circular_evidence'));
});

test('7. parser readiness: CSV deterministic; non-CSV unsupported → blocked_parser_unsupported', () => {
  const db = freshDb();
  const list = svc(db).listLocalKnowledgeFiles();
  const csvPrev = svc(db).previewKnowledgeAcquisition({ fileId: fileByName(list, CSV).fileId });
  const csvExt = csvPrev.preview!.extractionReadiness as Record<string, unknown>;
  assert.equal(csvExt.extractor, 'deterministic_csv');
  assert.equal(csvExt.ollamaNeeded, false);
  const txt = list.files.find((f) => f.extension === '.txt');
  if (txt) {
    const p = svc(db).previewKnowledgeAcquisition({ fileId: txt.fileId });
    assert.equal(p.preview!.decision, 'blocked_parser_unsupported');
  }
});

test('8. candidate claims are IN-MEMORY only: candidateOnly, non-publishable, and nothing is inserted', () => {
  const db = freshDb();
  const before = tableCount(db, 'mk_extracted_claims');
  const p = svc(db).previewKnowledgeAcquisition({ fileId: fileByName(svc(db).listLocalKnowledgeFiles(), CSV).fileId });
  const claims = p.preview!.candidateClaimsPreview as Record<string, unknown>[];
  assert.ok(claims.length > 0, 'candidate claims previewed');
  for (const c of claims) { assert.equal(c.candidateOnly, true); assert.equal(c.publishable, false); }
  const connector = claims.find((c) => c.fieldKey === 'connector_type');
  assert.ok(connector, 'connector candidate present');
  assert.equal(connector!.validationResult, 'valid', 'usb_c validates against the connector enum');
  assert.equal(tableCount(db, 'mk_extracted_claims'), before, 'no claim inserted');
});

test('9. an ambiguous wattage column is flagged, not silently mapped', () => {
  const db = freshDb();
  const p = svc(db).previewKnowledgeAcquisition({ fileId: fileByName(svc(db).listLocalKnowledgeFiles(), CSV).fileId });
  const ext = p.preview!.extractionReadiness as Record<string, unknown>;
  assert.ok((ext.ambiguousColumns as string[]).some((c) => c.toLowerCase() === 'wattage'), 'wattage flagged ambiguous');
});

test('10. evidence-request matching: supplier files give no independent candidate', () => {
  const db = freshDb();
  const { rowId: legacyId, profileId } = seedLegacyFromFile(db, CSV);
  const reqId = crypto.randomUUID(); const iso = new Date(T0).toISOString();
  db.prepare(`INSERT INTO mk_evidence_requests (id, profile_id, field_key, semantic_group, legacy_row_ids_json, requested_source_tier, reason, status, status_version, request_fingerprint, requested_by, created_at, updated_at)
    VALUES (?, ?, 'min_wattage', 'unknown_numeric_requirement', ?, 'T1', 'awaiting_independent_evidence', 'requested', 1, ?, 'u1', ?, ?)`)
    .run(reqId, profileId, JSON.stringify([legacyId]), `fp_${reqId.slice(0, 12)}`, iso, iso);
  const r = svc(db).getEvidenceRequestFileMatches();
  assert.ok(r.matches.length >= 1, 'request matched');
  const m = r.matches.find((x) => (x as Record<string, unknown>).requestId === reqId) as Record<string, unknown>;
  assert.equal(m.independentEvidence, false);
  assert.equal(m.recommendation, 'no_independent_candidate_blocked');
});

test('11. previewId is deterministic (no time / no random)', () => {
  const db = freshDb();
  const id = fileByName(svc(db).listLocalKnowledgeFiles(), CSV).fileId;
  const a = svc(db).previewKnowledgeAcquisition({ fileId: id }).preview!.previewId;
  const b = svc(db).previewKnowledgeAcquisition({ fileId: id }).preview!.previewId;
  assert.equal(a, b, 'stable previewId');
});

test('12. an unknown fileId is a clean not-found (never a path escape)', () => {
  const r = svc(freshDb()).previewKnowledgeAcquisition({ fileId: 'deadbeefdeadbeef' });
  assert.equal(r.found, false);
  assert.equal(r.preview, null);
  assert.equal(r.reason, 'file_not_found_in_allowlist');
});

test('13. ZERO database writes across every public call', () => {
  const db = freshDb();
  seedLegacyFromFile(db, CSV);
  const snap = () => ['mk_trusted_sources', 'mk_acquisition_jobs', 'mk_raw_documents', 'mk_extracted_claims', 'mk_fact_provenance', 'mk_evidence_requests', 'mobile_device_accessory_requirements'].map((t) => tableCount(db, t)).join(',');
  const before = snap();
  const list = svc(db).listLocalKnowledgeFiles();
  for (const f of list.files) svc(db).previewKnowledgeAcquisition({ fileId: f.fileId });
  svc(db).getEvidenceRequestFileMatches();
  assert.equal(snap(), before, 'no table row counts changed');
});

test('14. a non-circular non-duplicate supplier CSV is blocked by insufficient tier (T2 not independent)', () => {
  // freshDb has no legacy lineage -> supplier-accessories-basic.csv is non-circular, new content, supplier T2
  const db = freshDb();
  const f = fileByName(svc(db).listLocalKnowledgeFiles(), CSV);
  assert.equal(f.circular, false);
  assert.equal(f.dedup, 'new_content');
  assert.equal(f.decision, 'blocked_insufficient_tier');
});

test('15. discovery honours the file cap and skips excluded dirs (structural sanity)', () => {
  const r = svc(freshDb()).listLocalKnowledgeFiles();
  assert.ok(r.files.length <= 100, 'bounded by MAX_FILES');
  // no path component is an excluded dir
  for (const f of r.files) {
    for (const seg of f.relativePath.split('/')) assert.ok(!['node_modules', 'dist', 'build', '.git', 'backups', 'data', 'logs', 'screenshots', 'tmp', 'temp'].includes(seg), `no excluded segment: ${seg}`);
  }
  // sanity: at least the top-level csv fixture directory is readable
  assert.ok(readdirSync(resolve(ROOT, FIXTURES)).length > 0 && existsSync(join(resolve(ROOT, FIXTURES), CSV)));
});
