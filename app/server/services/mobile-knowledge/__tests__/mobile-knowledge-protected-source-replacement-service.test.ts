// MKI-16G: Protected Source Replacement PREVIEW — synthetic-fixture tests. Proves the deterministic decision matrix
// (replace/keep/defer/reject), circular-evidence rejection, protected-source tier-downgrade rejection, stale
// fingerprint handling, version prediction (v1 current -> proposed v2 WITHOUT creating it), and NO writes. All on
// disposable in-memory DBs; the current fact's v1 stays current throughout the preview.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeProtectedSourceReplacementService, REPLACEMENT_DECISIONS } from '../mobile-knowledge-protected-source-replacement.service.js';
import { freshDb, T0 } from './mki16c-harness.js';

const iso = new Date(T0).toISOString();
const svc = (db: DatabaseSync) => new MobileKnowledgeProtectedSourceReplacementService({ db: db as unknown as SqliteHandle });

function seedProfile(db: DatabaseSync): { modelId: string; profileId: string } {
  const brandId = crypto.randomUUID(); const modelId = crypto.randomUUID(); const profileId = crypto.randomUUID();
  db.prepare(`INSERT INTO device_brands (id, name, normalized_name, status) VALUES (?, 'S', 's', 'active')`).run(brandId);
  db.prepare(`INSERT INTO device_models (id, brand_id, family_id, name, normalized_name, release_year, status) VALUES (?, ?, NULL, 'M', 'm', 2024, 'active')`).run(modelId, brandId);
  db.prepare(`INSERT INTO mobile_device_profiles (id, device_model_id, updated_at) VALUES (?, ?, ?)`).run(profileId, modelId, iso);
  return { modelId, profileId };
}
function seedSource(db: DatabaseSync, o: { tier: string; kind?: string; active?: boolean; name?: string }): string {
  const id = crypto.randomUUID(); const nm = o.name ?? `src-${id.slice(0, 6)}`;
  db.prepare(`INSERT INTO mk_trusted_sources (id, source_name, source_name_normalized, source_kind, trust_tier, is_active, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'u', ?, ?)`)
    .run(id, nm, nm.toLowerCase(), o.kind ?? 'official_vendor', o.tier, o.active === false ? 0 : 1, iso, iso);
  return id;
}
function seedDoc(db: DatabaseSync, sourceId: string, o?: { published?: string; sha?: string }): string {
  const jobId = crypto.randomUUID(); const docId = crypto.randomUUID();
  db.prepare(`INSERT INTO mk_acquisition_jobs (id, source_id, target_kind, target_ref, mode, status, created_by, created_at, updated_at) VALUES (?, ?, 'device_model', 'x', 'manual_paste', 'extracted', 'u', ?, ?)`).run(jobId, sourceId, iso, iso);
  const content = `doc-${docId}`; const sha = o?.sha ?? crypto.createHash('sha256').update(content).digest('hex');
  db.prepare(`INSERT INTO mk_raw_documents (id, job_id, source_id, content_text, content_sha256, char_count, region, published_at, retrieved_at, capture_mode, parser_version, normalization_version, retention_state, created_at) VALUES (?, ?, ?, ?, ?, ?, 'global', ?, ?, 'manual_paste', 'p', 'nv', 'active', ?)`)
    .run(docId, jobId, sourceId, content, sha, content.length, o?.published ?? null, iso, iso);
  return docId;
}
function seedClaim(db: DatabaseSync, docId: string, o: { fieldKey: string; value: string; method?: string; status?: string; modelId?: string | null }): string {
  const id = crypto.randomUUID(); const jobId = (db.prepare('SELECT job_id j FROM mk_raw_documents WHERE id=?').get(docId) as { j: string }).j;
  const method = o.method ?? 'exact'; const decisive = method === 'exact' || method === 'normalized';
  const status = o.status ?? 'approved'; const q = `evidence for ${o.value}`;
  const fp = crypto.createHash('sha256').update(`${id}|${o.fieldKey}|${crypto.randomUUID()}`).digest('hex');
  db.prepare(`INSERT INTO mk_extracted_claims (id, raw_document_id, job_id, claim_fingerprint, resolved_device_model_id, field_key, field_value_raw, field_value_normalized, evidence_quote_raw, evidence_quote_normalized, evidence_start_offset, evidence_end_offset, evidence_match_method, extractor_kind, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?)`)
    .run(id, docId, jobId, fp, o.modelId ?? null, o.fieldKey, o.value, o.value, q, q.toLowerCase(), decisive ? 0 : null, decisive ? q.length : null, method, decisive ? status : 'technical_rejected', iso);
  return id;
}
// current governed fact = provenance is_current=1 backed by a claim/doc/source
function seedCurrentFact(db: DatabaseSync, o: { profileId: string; fieldKey: string; value: string; tier: string; kind?: string; entityKind?: string; published?: string }): { claimId: string; docId: string; sourceId: string } {
  const sourceId = seedSource(db, { tier: o.tier, kind: o.kind });
  const docId = seedDoc(db, sourceId, { published: o.published });
  const claimId = seedClaim(db, docId, { fieldKey: o.fieldKey, value: o.value });
  db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current) VALUES (?, ?, ?, ?, ?, 1, 'r', ?, 1)`)
    .run(crypto.randomUUID(), o.entityKind ?? 'device_profile', o.profileId, o.fieldKey, claimId, iso);
  return { claimId, docId, sourceId };
}
const snap = (db: DatabaseSync) => ({ prov: (db.prepare('SELECT COUNT(*) n FROM mk_fact_provenance').get() as { n: number }).n, currents: (db.prepare('SELECT COUNT(*) n FROM mk_fact_provenance WHERE is_current=1').get() as { n: number }).n, claims: (db.prepare('SELECT COUNT(*) n FROM mk_extracted_claims').get() as { n: number }).n });

test('16G-01 decision vocabulary is the closed four', () => {
  assert.deepEqual([...REPLACEMENT_DECISIONS], ['replace_current_fact', 'keep_current_fact', 'defer', 'reject_new_claim']);
});
test('16G-02 T0 current -> stronger independent T0 proposed (newer, exact, new value) => replace_current_fact', () => {
  const db = freshDb(); const { modelId, profileId } = seedProfile(db);
  seedCurrentFact(db, { profileId, fieldKey: 'battery_mah', value: '4900', tier: 'T0', published: '2023-01-01T00:00:00Z' });
  const src2 = seedSource(db, { tier: 'T0', kind: 'official_vendor' }); const doc2 = seedDoc(db, src2, { published: '2024-06-01T00:00:00Z' });
  const proposed = seedClaim(db, doc2, { fieldKey: 'battery_mah', value: '5000', method: 'exact', status: 'approved', modelId });
  const r = svc(db).previewProtectedReplacement({ entityId: profileId, fieldKey: 'battery_mah', proposedClaimId: proposed });
  assert.equal(r.recommendation, 'replace_current_fact');
  assert.equal(r.currentVersion, 1);
  assert.equal(r.proposedNextVersion, 2);
  assert.equal(r.writeEligibility.provenanceV2WouldBeCreated, false);
  assert.equal(r.previewOnly, true);
});
test('16G-03 protected T0 current -> T1 proposed => reject_new_claim (tier downgrade)', () => {
  const db = freshDb(); const { modelId, profileId } = seedProfile(db);
  seedCurrentFact(db, { profileId, fieldKey: 'battery_mah', value: '4900', tier: 'T0' });
  const src2 = seedSource(db, { tier: 'T1', kind: 'industry_db' }); const doc2 = seedDoc(db, src2);
  const proposed = seedClaim(db, doc2, { fieldKey: 'battery_mah', value: '5000', method: 'exact', status: 'approved', modelId });
  const r = svc(db).previewProtectedReplacement({ entityId: profileId, fieldKey: 'battery_mah', proposedClaimId: proposed });
  assert.equal(r.recommendation, 'reject_new_claim');
  assert.ok(r.blockers.includes('protected_source_tier_downgrade'));
  assert.equal(r.policyChecks.currentIsProtected, true);
});
test('16G-04 circular proposed (same evidence document) => reject_new_claim', () => {
  const db = freshDb(); const { modelId, profileId } = seedProfile(db);
  const cur = seedCurrentFact(db, { profileId, fieldKey: 'battery_mah', value: '5000', tier: 'T0' });
  const proposed = seedClaim(db, cur.docId, { fieldKey: 'battery_mah', value: '5000', method: 'exact', status: 'approved', modelId });   // SAME doc
  const r = svc(db).previewProtectedReplacement({ entityId: profileId, fieldKey: 'battery_mah', proposedClaimId: proposed });
  assert.equal(r.recommendation, 'reject_new_claim');
  assert.ok(r.blockers.includes('circular_evidence'));
  assert.equal(r.circularEvidenceCheck.circular, true);
});
test('16G-05 destination mismatch (wrong field) => reject_new_claim', () => {
  const db = freshDb(); const { modelId, profileId } = seedProfile(db);
  seedCurrentFact(db, { profileId, fieldKey: 'battery_mah', value: '5000', tier: 'T0' });
  const src2 = seedSource(db, { tier: 'T0' }); const doc2 = seedDoc(db, src2);
  const proposed = seedClaim(db, doc2, { fieldKey: 'charging_watts', value: '25', method: 'exact', status: 'approved', modelId });   // wrong field
  const r = svc(db).previewProtectedReplacement({ entityId: profileId, fieldKey: 'battery_mah', proposedClaimId: proposed });
  assert.equal(r.recommendation, 'reject_new_claim');
  assert.ok(r.blockers.includes('destination_mismatch'));
});
test('16G-06 stale fingerprint => reject_new_claim', () => {
  const db = freshDb(); const { modelId, profileId } = seedProfile(db);
  seedCurrentFact(db, { profileId, fieldKey: 'battery_mah', value: '4900', tier: 'T0', published: '2023-01-01T00:00:00Z' });
  const src2 = seedSource(db, { tier: 'T0' }); const doc2 = seedDoc(db, src2, { published: '2024-06-01T00:00:00Z' });
  const proposed = seedClaim(db, doc2, { fieldKey: 'battery_mah', value: '5000', method: 'exact', status: 'approved', modelId });
  const r = svc(db).previewProtectedReplacement({ entityId: profileId, fieldKey: 'battery_mah', proposedClaimId: proposed, destinationFingerprint: 'deadbeef' });
  assert.equal(r.recommendation, 'reject_new_claim');
  assert.ok(r.blockers.includes('stale_preview'));
});
test('16G-07 no current fact => no_current_governed_fact', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const r = svc(db).previewProtectedReplacement({ entityId: profileId, fieldKey: 'battery_mah', proposedClaimId: crypto.randomUUID() });
  assert.equal(r.found, false);
  assert.equal(r.reason, 'no_current_governed_fact');
});
test('16G-08 inactive proposed source => reject_new_claim', () => {
  const db = freshDb(); const { modelId, profileId } = seedProfile(db);
  seedCurrentFact(db, { profileId, fieldKey: 'battery_mah', value: '4900', tier: 'T0' });
  const src2 = seedSource(db, { tier: 'T0', active: false }); const doc2 = seedDoc(db, src2);
  const proposed = seedClaim(db, doc2, { fieldKey: 'battery_mah', value: '5000', method: 'exact', status: 'approved', modelId });
  const r = svc(db).previewProtectedReplacement({ entityId: profileId, fieldKey: 'battery_mah', proposedClaimId: proposed });
  assert.equal(r.recommendation, 'reject_new_claim');
  assert.ok(r.blockers.includes('proposed_source_inactive'));
});
test('16G-09 proposed value equals current => keep_current_fact', () => {
  const db = freshDb(); const { modelId, profileId } = seedProfile(db);
  seedCurrentFact(db, { profileId, fieldKey: 'battery_mah', value: '5000', tier: 'T0' });
  const src2 = seedSource(db, { tier: 'T0' }); const doc2 = seedDoc(db, src2);
  const proposed = seedClaim(db, doc2, { fieldKey: 'battery_mah', value: '5000', method: 'exact', status: 'approved', modelId });
  const r = svc(db).previewProtectedReplacement({ entityId: profileId, fieldKey: 'battery_mah', proposedClaimId: proposed });
  assert.equal(r.recommendation, 'keep_current_fact');
  assert.ok(r.warnings.includes('proposed_value_equals_current'));
});
test('16G-10 equal tier + non-exact evidence => defer', () => {
  const db = freshDb(); const { modelId, profileId } = seedProfile(db);
  seedCurrentFact(db, { profileId, fieldKey: 'battery_mah', value: '4900', tier: 'T0', published: '2023-01-01T00:00:00Z' });
  const src2 = seedSource(db, { tier: 'T0' }); const doc2 = seedDoc(db, src2, { published: '2024-06-01T00:00:00Z' });
  const proposed = seedClaim(db, doc2, { fieldKey: 'battery_mah', value: '5000', method: 'normalized', status: 'approved', modelId });
  const r = svc(db).previewProtectedReplacement({ entityId: profileId, fieldKey: 'battery_mah', proposedClaimId: proposed });
  assert.equal(r.recommendation, 'defer');
});
test('16G-11 unapproved proposed claim => reject_new_claim (not publishable)', () => {
  const db = freshDb(); const { modelId, profileId } = seedProfile(db);
  seedCurrentFact(db, { profileId, fieldKey: 'battery_mah', value: '4900', tier: 'T0' });
  const src2 = seedSource(db, { tier: 'T0' }); const doc2 = seedDoc(db, src2);
  const proposed = seedClaim(db, doc2, { fieldKey: 'battery_mah', value: '5000', method: 'exact', status: 'pending', modelId });
  const r = svc(db).previewProtectedReplacement({ entityId: profileId, fieldKey: 'battery_mah', proposedClaimId: proposed });
  assert.equal(r.recommendation, 'reject_new_claim');
  assert.ok(r.blockers.includes('proposed_claim_not_approved'));
});
test('16G-12 proposed claim not found => reject with found:true', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  seedCurrentFact(db, { profileId, fieldKey: 'battery_mah', value: '5000', tier: 'T0' });
  const r = svc(db).previewProtectedReplacement({ entityId: profileId, fieldKey: 'battery_mah', proposedClaimId: crypto.randomUUID() });
  assert.equal(r.reason, 'proposed_claim_not_found');
  assert.ok(r.currentFact != null);
});
test('16G-13 recommendation is always one of the closed four; allowedDecisions is a subset', () => {
  const db = freshDb(); const { modelId, profileId } = seedProfile(db);
  seedCurrentFact(db, { profileId, fieldKey: 'battery_mah', value: '4900', tier: 'T0', published: '2023-01-01T00:00:00Z' });
  const src2 = seedSource(db, { tier: 'T0' }); const doc2 = seedDoc(db, src2, { published: '2024-06-01T00:00:00Z' });
  const proposed = seedClaim(db, doc2, { fieldKey: 'battery_mah', value: '5000', method: 'exact', status: 'approved', modelId });
  const r = svc(db).previewProtectedReplacement({ entityId: profileId, fieldKey: 'battery_mah', proposedClaimId: proposed });
  assert.ok((REPLACEMENT_DECISIONS as readonly string[]).includes(r.recommendation));
  assert.ok(r.allowedDecisions.every((d) => (REPLACEMENT_DECISIONS as readonly string[]).includes(d)));
});
test('16G-14 the preview WRITES NOTHING and v1 stays current', () => {
  const db = freshDb(); const { modelId, profileId } = seedProfile(db);
  seedCurrentFact(db, { profileId, fieldKey: 'battery_mah', value: '4900', tier: 'T0', published: '2023-01-01T00:00:00Z' });
  const src2 = seedSource(db, { tier: 'T0' }); const doc2 = seedDoc(db, src2, { published: '2024-06-01T00:00:00Z' });
  const proposed = seedClaim(db, doc2, { fieldKey: 'battery_mah', value: '5000', method: 'exact', status: 'approved', modelId });
  const before = snap(db);
  const s = svc(db);
  s.previewProtectedReplacement({ entityId: profileId, fieldKey: 'battery_mah', proposedClaimId: proposed });
  s.previewProtectedReplacement({ entityId: profileId, fieldKey: 'battery_mah', proposedClaimId: proposed, destinationFingerprint: 'x' });
  assert.deepEqual(snap(db), before);
  assert.equal((db.prepare(`SELECT fact_version v FROM mk_fact_provenance WHERE entity_id=? AND field_key='battery_mah' AND is_current=1`).get(profileId) as { v: number }).v, 1);
});
