// MKI-16H: Provenance Versioning / Supersession / Integrity / Simulator — synthetic-fixture tests. Proves version
// chain reads, supersession graph classification, the integrity engine (version_gap, source_tier_downgrade +
// defence-in-depth checks the DB CHECK/indexes already enforce), version comparison, and the NON-WRITING simulator
// (v1->v2 projection with no write). All on disposable in-memory DBs; Dev DB is never touched.
//
// NOTE ON SEEDING ORDER: mk_fact_provenance.superseded_by_provenance_id is a DEFERRABLE FK; outside a transaction it
// is checked immediately, so a predecessor must be inserted AFTER its successor exists (we seed current-first).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeProvenanceVersioningService, SUPERSESSION_DECISIONS } from '../mobile-knowledge-provenance-versioning.service.js';
import { freshDb, seedSourceJobDoc, seedClaim, T0 } from './mki16c-harness.js';

const iso = new Date(T0).toISOString();
const at = (mins: number) => new Date(T0 + mins * 60000).toISOString();
const svc = (db: DatabaseSync) => new MobileKnowledgeProvenanceVersioningService({ db: db as unknown as SqliteHandle });

function seedProfile(db: DatabaseSync): { modelId: string; profileId: string } {
  const brandId = crypto.randomUUID(); const modelId = crypto.randomUUID(); const profileId = crypto.randomUUID();
  db.prepare(`INSERT INTO device_brands (id, name, normalized_name, status) VALUES (?, 'S', 's', 'active')`).run(brandId);
  db.prepare(`INSERT INTO device_models (id, brand_id, family_id, name, normalized_name, release_year, status) VALUES (?, ?, NULL, 'M', 'm', 2024, 'active')`).run(modelId, brandId);
  db.prepare(`INSERT INTO mobile_device_profiles (id, device_model_id, updated_at) VALUES (?, ?, ?)`).run(profileId, modelId, iso);
  return { modelId, profileId };
}
function seedVersion(db: DatabaseSync, o: { entityId: string; fieldKey: string; value: string; version: number; isCurrent: boolean; supersededBy?: string | null; approvedAt?: string; tier?: string; entityKind?: string; provId?: string }): { provId: string; claimId: string } {
  const provId = o.provId ?? crypto.randomUUID();
  const d = seedSourceJobDoc(db, { trustTier: o.tier ?? 'T0' });
  const claimId = seedClaim(db, d, { fieldKey: o.fieldKey, valueRaw: o.value, valueNormalized: o.value, status: 'approved', matchMethod: 'exact' });
  db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current, superseded_by_provenance_id) VALUES (?, ?, ?, ?, ?, ?, 'r', ?, ?, ?)`)
    .run(provId, o.entityKind ?? 'device_profile', o.entityId, o.fieldKey, claimId, o.version, o.approvedAt ?? iso, o.isCurrent ? 1 : 0, o.supersededBy ?? null);
  return { provId, claimId };
}

test('16H-01 decision vocabulary is closed four', () => { assert.deepEqual([...SUPERSESSION_DECISIONS], ['replace_current_fact', 'keep_current_fact', 'defer', 'reject_new_claim']); });
test('16H-02 single v1 current chain', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  seedVersion(db, { entityId: profileId, fieldKey: 'battery_mah', value: '5000', version: 1, isCurrent: true });
  const c = svc(db).getFactVersionChain({ entityId: profileId, fieldKey: 'battery_mah' });
  assert.equal(c.found, true); assert.equal(c.versions.length, 1); assert.equal(c.currentVersion, 1);
  assert.equal(c.versions[0].isCurrent, true); assert.equal(c.versions[0].effectiveTo, null);
  assert.equal(c.holds, true); assert.ok(c.warnings.includes('derived_effective_time'));
  assert.equal(svc(db).getFactSupersessionGraph({ entityId: profileId, fieldKey: 'battery_mah' }).classification, 'current_only');
});
test('16H-03 v1 historical + v2 current: order, predecessor/successor, derived effective ranges', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const v2 = crypto.randomUUID();
  seedVersion(db, { entityId: profileId, fieldKey: 'battery_mah', value: '5000', version: 2, isCurrent: true, provId: v2, approvedAt: at(10) });   // successor first
  seedVersion(db, { entityId: profileId, fieldKey: 'battery_mah', value: '4900', version: 1, isCurrent: false, supersededBy: v2, approvedAt: at(0) });
  const c = svc(db).getFactVersionChain({ entityId: profileId, fieldKey: 'battery_mah' });
  assert.equal(c.versions.length, 2); assert.equal(c.currentVersion, 2);
  const one = c.versions.find((v) => v.factVersion === 1)!; const two = c.versions.find((v) => v.factVersion === 2)!;
  assert.equal(one.supersededByProvenanceId, v2); assert.equal(two.supersedesProvenanceId, one.provenanceId);
  assert.equal(one.effectiveTo, two.effectiveFrom); assert.equal(two.effectiveTo, null); assert.equal(c.holds, true);
});
test('16H-04 v1/v2 historical + v3 current => valid_linear_chain', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const v2 = crypto.randomUUID(); const v3 = crypto.randomUUID();
  seedVersion(db, { entityId: profileId, fieldKey: 'battery_mah', value: '50', version: 3, isCurrent: true, provId: v3, approvedAt: at(20) });
  seedVersion(db, { entityId: profileId, fieldKey: 'battery_mah', value: '49', version: 2, isCurrent: false, supersededBy: v3, provId: v2, approvedAt: at(10) });
  seedVersion(db, { entityId: profileId, fieldKey: 'battery_mah', value: '48', version: 1, isCurrent: false, supersededBy: v2, approvedAt: at(0) });
  const c = svc(db).getFactVersionChain({ entityId: profileId, fieldKey: 'battery_mah' });
  assert.equal(c.currentVersion, 3); assert.equal(c.holds, true);
  const g = svc(db).getFactSupersessionGraph({ entityId: profileId, fieldKey: 'battery_mah' });
  assert.equal(g.classification, 'valid_linear_chain'); assert.equal(g.chainDepth, 3); assert.equal(g.branchCount, 0);
});
test('16H-05 empty chain when no provenance', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const c = svc(db).getFactVersionChain({ entityId: profileId, fieldKey: 'battery_mah' });
  assert.equal(c.found, false); assert.equal(c.versions.length, 0); assert.equal(c.holds, true);
});
test('16H-06 healthy single-version chain has NO integrity findings (defence-in-depth, DB-enforced invariants)', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  seedVersion(db, { entityId: profileId, fieldKey: 'battery_mah', value: '5000', version: 1, isCurrent: true });
  const c = svc(db).getFactVersionChain({ entityId: profileId, fieldKey: 'battery_mah' });
  for (const id of ['duplicate_current', 'current_with_successor', 'historical_without_successor', 'duplicate_version', 'supersession_cycle', 'current_not_highest_version']) {
    assert.ok(!c.integrity.findings.some((f) => f.checkId === id), `no ${id} on a healthy chain`);
  }
});
test('16H-08 version gap (v1 -> v3) is flagged', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const v3 = crypto.randomUUID();
  seedVersion(db, { entityId: profileId, fieldKey: 'battery_mah', value: '50', version: 3, isCurrent: true, provId: v3, approvedAt: at(10) });
  seedVersion(db, { entityId: profileId, fieldKey: 'battery_mah', value: '48', version: 1, isCurrent: false, supersededBy: v3, approvedAt: at(0) });
  const c = svc(db).getFactVersionChain({ entityId: profileId, fieldKey: 'battery_mah' });
  assert.ok(c.integrity.findings.some((f) => f.checkId === 'version_gap'));
});
test('16H-11 source tier downgrade across the chain is flagged', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const v2 = crypto.randomUUID();
  seedVersion(db, { entityId: profileId, fieldKey: 'battery_mah', value: '50', version: 2, isCurrent: true, provId: v2, tier: 'T2', approvedAt: at(10) });
  seedVersion(db, { entityId: profileId, fieldKey: 'battery_mah', value: '48', version: 1, isCurrent: false, supersededBy: v2, tier: 'T0', approvedAt: at(0) });
  const c = svc(db).getFactVersionChain({ entityId: profileId, fieldKey: 'battery_mah' });
  assert.ok(c.integrity.findings.some((f) => f.checkId === 'source_tier_downgrade'));
});
test('16H-12 comparison v1->v2 classifies value change + source/evidence deltas', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const v2 = crypto.randomUUID();
  seedVersion(db, { entityId: profileId, fieldKey: 'battery_mah', value: '5000', version: 2, isCurrent: true, provId: v2, tier: 'T0', approvedAt: at(10) });
  seedVersion(db, { entityId: profileId, fieldKey: 'battery_mah', value: '4900', version: 1, isCurrent: false, supersededBy: v2, tier: 'T1', approvedAt: at(0) });
  const r = svc(db).getFactVersionComparison({ entityId: profileId, fieldKey: 'battery_mah' });
  assert.equal(r.found, true); assert.equal(r.comparison!.valueChanged, true);
  assert.equal(r.comparison!.sourceTierDelta, 'upgraded'); assert.equal(r.comparison!.freshnessDelta, 'newer');
  assert.ok(r.classifications.includes('value_changed') && r.classifications.includes('source_upgraded'));
});

// ─────────────────────────────── simulator (no write)
test('16H-13 simulate replace v1->v2 projects the transition without writing', () => {
  const db = freshDb(); const { modelId, profileId } = seedProfile(db);
  const cur = seedVersion(db, { entityId: profileId, fieldKey: 'battery_mah', value: '4900', version: 1, isCurrent: true, tier: 'T0' });
  const d = seedSourceJobDoc(db, { trustTier: 'T0' });
  const proposed = seedClaim(db, d, { fieldKey: 'battery_mah', valueRaw: '5000', valueNormalized: '5000', status: 'approved', matchMethod: 'exact', resolvedDeviceModelId: modelId });
  const before = { prov: (db.prepare('SELECT COUNT(*) n FROM mk_fact_provenance').get() as { n: number }).n, currents: (db.prepare('SELECT COUNT(*) n FROM mk_fact_provenance WHERE is_current=1').get() as { n: number }).n };
  const s = svc(db).simulateFactSupersession({ currentProvenanceId: cur.provId, proposedClaimId: proposed, decision: 'replace_current_fact' });
  assert.equal(s.accepted, true); assert.equal(s.writesPerformed, false); assert.equal(s.previewOnly, true);
  assert.equal(s.projection!.expectedNewVersion, 2); assert.equal(s.projection!.currentExpectedIsCurrent, 0); assert.equal(s.projection!.proposedExpectedIsCurrent, 1);
  assert.deepEqual(s.projection!.expectedAudit, ['fact_superseded', 'fact_published']);
  assert.deepEqual({ prov: (db.prepare('SELECT COUNT(*) n FROM mk_fact_provenance').get() as { n: number }).n, currents: (db.prepare('SELECT COUNT(*) n FROM mk_fact_provenance WHERE is_current=1').get() as { n: number }).n }, before);
  assert.equal((db.prepare(`SELECT fact_version v FROM mk_fact_provenance WHERE id=?`).get(cur.provId) as { v: number }).v, 1);
});
test('16H-14 simulate rejects circular / downgrade / stale', () => {
  const db = freshDb(); const { modelId, profileId } = seedProfile(db);
  const cur = seedVersion(db, { entityId: profileId, fieldKey: 'battery_mah', value: '4900', version: 1, isCurrent: true, tier: 'T0' });
  const curDoc = (db.prepare('SELECT raw_document_id d FROM mk_extracted_claims WHERE id=?').get(cur.claimId) as { d: string }).d;
  const circClaim = seedClaim(db, { jobId: (db.prepare('SELECT job_id j FROM mk_raw_documents WHERE id=?').get(curDoc) as { j: string }).j, documentId: curDoc }, { fieldKey: 'battery_mah', valueRaw: '5000', valueNormalized: '5000', status: 'approved', resolvedDeviceModelId: modelId });
  const circ = svc(db).simulateFactSupersession({ currentProvenanceId: cur.provId, proposedClaimId: circClaim, decision: 'replace_current_fact' });
  assert.equal(circ.accepted, false); assert.equal(circ.checks.circular, true);
  const dLow = seedSourceJobDoc(db, { trustTier: 'T2' });
  const lowClaim = seedClaim(db, dLow, { fieldKey: 'battery_mah', valueRaw: '5000', valueNormalized: '5000', status: 'approved', matchMethod: 'exact', resolvedDeviceModelId: modelId });
  const low = svc(db).simulateFactSupersession({ currentProvenanceId: cur.provId, proposedClaimId: lowClaim, decision: 'replace_current_fact' });
  assert.equal(low.accepted, false); assert.equal(low.checks.protectedTierDowngrade, true);
  const dOk = seedSourceJobDoc(db, { trustTier: 'T0' });
  const okClaim = seedClaim(db, dOk, { fieldKey: 'battery_mah', valueRaw: '5000', valueNormalized: '5000', status: 'approved', matchMethod: 'exact', resolvedDeviceModelId: modelId });
  const stale = svc(db).simulateFactSupersession({ currentProvenanceId: cur.provId, proposedClaimId: okClaim, decision: 'replace_current_fact', destinationFingerprint: 'deadbeef' });
  assert.equal(stale.accepted, false); assert.equal(stale.checks.staleFingerprint, true);
});
test('16H-15 simulate keep/defer never accept a replacement and write nothing', () => {
  const db = freshDb(); const { modelId, profileId } = seedProfile(db);
  const cur = seedVersion(db, { entityId: profileId, fieldKey: 'battery_mah', value: '5000', version: 1, isCurrent: true, tier: 'T0' });
  const d = seedSourceJobDoc(db, { trustTier: 'T0' });
  const proposed = seedClaim(db, d, { fieldKey: 'battery_mah', valueRaw: '5000', valueNormalized: '5000', status: 'approved', matchMethod: 'exact', resolvedDeviceModelId: modelId });
  for (const decision of ['keep_current_fact', 'defer']) {
    const s = svc(db).simulateFactSupersession({ currentProvenanceId: cur.provId, proposedClaimId: proposed, decision });
    assert.equal(s.accepted, false); assert.equal(s.writesPerformed, false); assert.equal(s.projection, null);
  }
  assert.equal((db.prepare('SELECT COUNT(*) n FROM mk_fact_provenance WHERE is_current=1').get() as { n: number }).n, 1);
});
test('16H-16 integrity summary + adoptedLegacyRowId derived from audit', () => {
  const db = freshDb(); const { profileId } = seedProfile(db);
  const seeded = seedVersion(db, { entityId: profileId, fieldKey: 'connector_type', value: 'usb_c', version: 1, isCurrent: true, entityKind: 'accessory_fact' });
  db.prepare(`INSERT INTO mk_knowledge_audit_events (id, entity_kind, entity_id, event_type, actor_id, details_json, created_at) VALUES (?, 'claim', ?, 'legacy_equivalent_row_adopted', 'op', ?, ?)`)
    .run(crypto.randomUUID(), seeded.claimId, JSON.stringify({ adoptedLegacyRowId: 'legacy-row-xyz' }), iso);
  const c = svc(db).getFactVersionChain({ entityKind: 'accessory_fact', entityId: profileId, fieldKey: 'connector_type' });
  assert.equal(c.versions[0].adoptedLegacyRowId, 'legacy-row-xyz');
  const integ = svc(db).getProvenanceIntegritySummary({ entityId: profileId });
  assert.equal(integ.holds, true); assert.equal(integ.criticalCount, 0);
});
