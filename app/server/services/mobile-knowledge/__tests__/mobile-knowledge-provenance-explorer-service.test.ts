// MKI-16E: Device Knowledge 360, Provenance Explorer & Governed Read Models — read-only service tests.
// Proves the reader returns governed current facts (is_current=1 + approved claim) ONLY, exposes the full
// provenance chain and evidence trace, runs the integrity engine without mutating, and — critically — that the
// assistant safe-read contract NEVER falls back to an unpublished claim, the physical column, or a legacy row.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeProvenanceExplorerService } from '../mobile-knowledge-provenance-explorer.service.js';
import { freshDb, seedSourceJobDoc, seedClaim, T0 } from './mki16c-harness.js';

const svc = (db: DatabaseSync) => new MobileKnowledgeProvenanceExplorerService({ db: db as unknown as SqliteHandle });
const iso = new Date(T0).toISOString();

function seedDevice(db: DatabaseSync, opts?: { brand?: string; model?: string; year?: number }): { modelId: string; profileId: string } {
  const brandId = crypto.randomUUID(); const modelId = crypto.randomUUID(); const profileId = crypto.randomUUID();
  db.prepare(`INSERT INTO device_brands (id, name, normalized_name, status) VALUES (?, ?, ?, 'active')`).run(brandId, opts?.brand ?? 'Samsung', (opts?.brand ?? 'samsung').toLowerCase());
  db.prepare(`INSERT INTO device_models (id, brand_id, family_id, name, normalized_name, release_year, status) VALUES (?, ?, NULL, ?, ?, ?, 'active')`)
    .run(modelId, brandId, opts?.model ?? 'Galaxy A15', (opts?.model ?? 'galaxy a15').toLowerCase(), opts?.year ?? 2024);
  db.prepare(`INSERT INTO mobile_device_profiles (id, device_model_id, updated_at) VALUES (?, ?, ?)`).run(profileId, modelId, iso);
  return { modelId, profileId };
}

// insert an approved claim + a current provenance row (fact_version=1) — the governed path.
function publishFact(db: DatabaseSync, docIds: { jobId: string; documentId: string }, opts: { modelId: string; profileId: string; entityKind: 'device_profile' | 'accessory_fact'; fieldKey: string; valueRaw: string; valueNorm?: string; unit?: string | null; approver?: string }): { claimId: string; provenanceId: string } {
  const claimId = seedClaim(db, docIds, { fieldKey: opts.fieldKey, valueRaw: opts.valueRaw, valueNormalized: opts.valueNorm ?? opts.valueRaw, unit: opts.unit ?? null, status: 'approved', resolvedDeviceModelId: opts.modelId });
  const provenanceId = crypto.randomUUID();
  db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current) VALUES (?, ?, ?, ?, ?, 1, ?, ?, 1)`)
    .run(provenanceId, opts.entityKind, opts.profileId, opts.fieldKey, claimId, opts.approver ?? 'reviewer-1', iso);
  return { claimId, provenanceId };
}

function seedAccessoryRow(db: DatabaseSync, profileId: string, opts: { key: string; value: string; sourceKind?: string; status?: string }): string {
  const id = crypto.randomUUID();
  const lifecycle = opts.status ?? 'active';
  const retired = lifecycle === 'active' ? { at: null, by: null, reason: null } : { at: iso, by: 'u1', reason: 'legacy_conflict' };
  db.prepare(`INSERT INTO mobile_device_accessory_requirements (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, match_rule, is_required, knowledge_status, confidence_score, source_kind, created_at, updated_at, lifecycle_status, retired_at, retired_by, retirement_reason) VALUES (?, ?, 'charger', ?, ?, 'exact', 1, 'verified', 0.9, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, profileId, opts.key, opts.value, opts.sourceKind ?? 'imported_csv', iso, iso, lifecycle, retired.at, retired.by, retired.reason);
  return id;
}

// ─────────────────────────────────────────────────────── Device Knowledge 360
test('MKI16E-01 getDeviceKnowledge360 requires an id', () => {
  const db = freshDb();
  const r = svc(db).getDeviceKnowledge360({});
  assert.equal(r.resolved, false);
  assert.equal(r.reason, 'deviceModelId_or_profileId_required');
});

test('MKI16E-02 unknown device -> resolved:false device_not_found', () => {
  const db = freshDb();
  const r = svc(db).getDeviceKnowledge360({ profileId: crypto.randomUUID() });
  assert.equal(r.resolved, false);
  assert.equal(r.reason, 'device_not_found');
});

test('MKI16E-03 identity resolves by deviceModelId and profileId alike', () => {
  const db = freshDb();
  const { modelId, profileId } = seedDevice(db, { brand: 'Samsung', model: 'Galaxy A15', year: 2024 });
  const byModel = svc(db).getDeviceKnowledge360({ deviceModelId: modelId });
  const byProfile = svc(db).getDeviceKnowledge360({ profileId });
  assert.equal(byModel.identity?.profileId, profileId);
  assert.equal(byProfile.identity?.deviceModelId, modelId);
  assert.equal(byModel.identity?.brand, 'Samsung');
  assert.equal(byModel.identity?.releaseYear, 2024);
});

test('MKI16E-04 model without a rich profile -> resolved:true, profile_missing, no governed facts', () => {
  const db = freshDb();
  const brandId = crypto.randomUUID(); const modelId = crypto.randomUUID();
  db.prepare(`INSERT INTO device_brands (id, name, normalized_name, status) VALUES (?, 'X', 'x', 'active')`).run(brandId);
  db.prepare(`INSERT INTO device_models (id, brand_id, family_id, name, normalized_name, release_year, status) VALUES (?, ?, NULL, 'M', 'm', 2023, 'active')`).run(modelId, brandId);
  const r = svc(db).getDeviceKnowledge360({ deviceModelId: modelId });
  assert.equal(r.resolved, true);
  assert.equal(r.reason, 'profile_missing');
  assert.equal(r.governedCurrentFacts.length, 0);
});

test('MKI16E-05 governed current facts reflect is_current=1 provenance joined to evidence', () => {
  const db = freshDb();
  const { modelId, profileId } = seedDevice(db);
  const d = seedSourceJobDoc(db);
  publishFact(db, d, { modelId, profileId, entityKind: 'device_profile', fieldKey: 'battery_mah', valueRaw: '5000', unit: 'mAh' });
  const r = svc(db).getDeviceKnowledge360({ profileId });
  assert.equal(r.governedCurrentFacts.length, 1);
  const f = r.governedCurrentFacts[0];
  assert.equal(f.fieldKey, 'battery_mah');
  assert.equal(f.value, '5000');
  assert.equal(f.factVersion, 1);
  assert.equal(f.claimStatus, 'approved');
  assert.ok(f.sourceName && f.trustTier === 'T0');
  assert.ok(f.evidenceQuote && f.evidenceMatchMethod === 'exact');
});

test('MKI16E-06 limits are advertised (claims 50, audit 50, history 100)', () => {
  const db = freshDb();
  const { profileId } = seedDevice(db);
  const r = svc(db).getDeviceKnowledge360({ profileId });
  assert.deepEqual(r.limits, { claims: 50, audit: 50, history: 100 });
});

test('MKI16E-07 accessory destination snapshot marks provenance-backed vs legacy', () => {
  const db = freshDb();
  const { modelId, profileId } = seedDevice(db);
  const d = seedSourceJobDoc(db);
  publishFact(db, d, { modelId, profileId, entityKind: 'accessory_fact', fieldKey: 'connector_type', valueRaw: 'USB-C', valueNorm: 'usb_c' });
  seedAccessoryRow(db, profileId, { key: 'connector_type', value: 'usb_c' });       // provenance-backed field
  seedAccessoryRow(db, profileId, { key: 'min_wattage', value: '25' });             // legacy, no provenance
  const r = svc(db).getDeviceKnowledge360({ profileId });
  const connector = r.accessoryDestinationRows.find((x) => x.requirementKey === 'connector_type')!;
  const wattage = r.accessoryDestinationRows.find((x) => x.requirementKey === 'min_wattage')!;
  assert.equal(connector.provenanceBacked, true);
  assert.equal(wattage.provenanceBacked, false);
});

test('MKI16E-08 lifecycle counts group active/retired', () => {
  const db = freshDb();
  const { profileId } = seedDevice(db);
  seedAccessoryRow(db, profileId, { key: 'connector_type', value: 'usb_c', status: 'active' });
  seedAccessoryRow(db, profileId, { key: 'connector_type', value: 'lightning', status: 'retired' });
  const r = svc(db).getDeviceKnowledge360({ profileId });
  assert.equal(r.lifecycleCounts.active, 1);
  assert.equal(r.lifecycleCounts.retired, 1);
});

test('MKI16E-09 claim summary counts by status for the resolved model', () => {
  const db = freshDb();
  const { modelId, profileId } = seedDevice(db);
  const d = seedSourceJobDoc(db);
  seedClaim(db, d, { fieldKey: 'battery_mah', status: 'pending', resolvedDeviceModelId: modelId });
  seedClaim(db, d, { fieldKey: 'charging_watts', status: 'approved', resolvedDeviceModelId: modelId });
  const r = svc(db).getDeviceKnowledge360({ profileId });
  assert.equal(r.claimSummary.total, 2);
  assert.equal(r.claimSummary.pending, 1);
  assert.equal(r.claimSummary.approved, 1);
});

// ─────────────────────────────────────────────────────── Provenance chain
test('MKI16E-10 getFactProvenanceChain requires entityId and fieldKey', () => {
  const db = freshDb();
  assert.throws(() => svc(db).getFactProvenanceChain({ entityId: 'x' }));
  assert.throws(() => svc(db).getFactProvenanceChain({ fieldKey: 'battery_mah' }));
});

test('MKI16E-11 provenance chain returns the current version with evidence + source', () => {
  const db = freshDb();
  const { modelId, profileId } = seedDevice(db);
  const d = seedSourceJobDoc(db);
  publishFact(db, d, { modelId, profileId, entityKind: 'device_profile', fieldKey: 'battery_mah', valueRaw: '5000', unit: 'mAh' });
  const r = svc(db).getFactProvenanceChain({ entityId: profileId, fieldKey: 'battery_mah' });
  assert.equal(r.chain.length, 1);
  assert.equal((r.chain[0] as { isCurrent: number }).isCurrent, 1);
  assert.equal((r.chain[0] as { factVersion: number }).factVersion, 1);
  assert.ok((r.chain[0] as { sourceName: string }).sourceName);
});

test('MKI16E-12 provenance chain orders versions descending and shows the supersede link', () => {
  const db = freshDb();
  const { modelId, profileId } = seedDevice(db);
  const d = seedSourceJobDoc(db);
  // v1 (superseded) -> v2 (current)
  const p2 = crypto.randomUUID();
  const c1 = seedClaim(db, d, { fieldKey: 'battery_mah', valueRaw: '4900', status: 'approved', resolvedDeviceModelId: modelId });
  const c2 = seedClaim(db, d, { fieldKey: 'battery_mah', valueRaw: '5000', status: 'approved', resolvedDeviceModelId: modelId });
  // insert the current v2 FIRST so the v1 -> v2 supersede FK resolves (we are not inside a deferred transaction here)
  db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current) VALUES (?, 'device_profile', ?, 'battery_mah', ?, 2, 'r', ?, 1)`).run(p2, profileId, c2, iso);
  db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current, superseded_by_provenance_id) VALUES (?, 'device_profile', ?, 'battery_mah', ?, 1, 'r', ?, 0, ?)`).run(crypto.randomUUID(), profileId, c1, iso, p2);
  const r = svc(db).getFactProvenanceChain({ entityId: profileId, fieldKey: 'battery_mah' });
  assert.equal(r.chain.length, 2);
  assert.equal((r.chain[0] as { factVersion: number }).factVersion, 2);
  assert.equal((r.chain[1] as { supersededBy: string }).supersededBy, p2);
});

// ─────────────────────────────────────────────────────── Evidence trace
test('MKI16E-13 getClaimEvidenceTrace returns claim -> document -> source', () => {
  const db = freshDb();
  const { modelId } = seedDevice(db);
  const d = seedSourceJobDoc(db);
  const claimId = seedClaim(db, d, { fieldKey: 'battery_mah', valueRaw: '5000', status: 'approved', resolvedDeviceModelId: modelId });
  const r = svc(db).getClaimEvidenceTrace({ claimId });
  assert.equal(r.found, true);
  assert.equal((r.trace as { fieldKey: string }).fieldKey, 'battery_mah');
  assert.ok((r.trace as { sourceName: string }).sourceName);
  assert.ok((r.trace as { contentSha256: string }).contentSha256);
});

test('MKI16E-14 evidence trace for a missing claim -> found:false', () => {
  const db = freshDb();
  const r = svc(db).getClaimEvidenceTrace({ claimId: crypto.randomUUID() });
  assert.equal(r.found, false);
  assert.equal(r.trace, null);
});

// ─────────────────────────────────────────────────────── Integrity engine
test('MKI16E-15 integrity is all-ok on a clean governed device', () => {
  const db = freshDb();
  const { modelId, profileId } = seedDevice(db);
  const d = seedSourceJobDoc(db);
  publishFact(db, d, { modelId, profileId, entityKind: 'device_profile', fieldKey: 'battery_mah', valueRaw: '5000', unit: 'mAh' });
  const s = svc(db).getKnowledgeIntegritySummary({ profileId });
  assert.equal(s.criticalCount, 0);
  assert.equal(s.healthy, true);
  assert.ok(s.checks.length >= 18);
});

test('MKI16E-16 integrity flags a current fact backed by a non-approved claim', () => {
  const db = freshDb();
  const { modelId, profileId } = seedDevice(db);
  const d = seedSourceJobDoc(db);
  const c = seedClaim(db, d, { fieldKey: 'battery_mah', valueRaw: '5000', status: 'pending', resolvedDeviceModelId: modelId });
  db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current) VALUES (?, 'device_profile', ?, 'battery_mah', ?, 1, 'r', ?, 1)`).run(crypto.randomUUID(), profileId, c, iso);
  const s = svc(db).getKnowledgeIntegritySummary({ profileId });
  const check = s.checks.find((x) => x.checkId === 'current_fact_claim_not_approved')!;
  assert.equal(check.ok, false);
  assert.equal(check.count, 1);
  assert.equal(check.severity, 'critical');
  assert.equal(s.healthy, false);
});

test('MKI16E-17 integrity flags provenance for an unknown field_key', () => {
  const db = freshDb();
  const { modelId, profileId } = seedDevice(db);
  const d = seedSourceJobDoc(db);
  const c = seedClaim(db, d, { fieldKey: 'battery_mah', valueRaw: '5000', status: 'approved', resolvedDeviceModelId: modelId });
  // provenance.field_key is a non-registry key
  db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current) VALUES (?, 'device_profile', ?, 'weight_grams', ?, 1, 'r', ?, 1)`).run(crypto.randomUUID(), profileId, c, iso);
  const s = svc(db).getKnowledgeIntegritySummary({ profileId });
  assert.equal(s.checks.find((x) => x.checkId === 'provenance_unknown_field')!.ok, false);
});

test('MKI16E-18 integrity flags conflicting active accessory values', () => {
  const db = freshDb();
  const { profileId } = seedDevice(db);
  seedAccessoryRow(db, profileId, { key: 'connector_type', value: 'usb_c', status: 'active' });
  seedAccessoryRow(db, profileId, { key: 'connector_type', value: 'lightning', status: 'active' });
  const s = svc(db).getKnowledgeIntegritySummary({ profileId });
  assert.equal(s.checks.find((x) => x.checkId === 'conflicting_active_accessory_values')!.ok, false);
});

test('MKI16E-19 integrity summary running does NOT mutate any row', () => {
  const db = freshDb();
  const { modelId, profileId } = seedDevice(db);
  const d = seedSourceJobDoc(db);
  publishFact(db, d, { modelId, profileId, entityKind: 'device_profile', fieldKey: 'battery_mah', valueRaw: '5000' });
  const before = {
    prov: (db.prepare('SELECT COUNT(*) n FROM mk_fact_provenance').get() as { n: number }).n,
    claims: (db.prepare('SELECT COUNT(*) n FROM mk_extracted_claims').get() as { n: number }).n,
    audit: (db.prepare('SELECT COUNT(*) n FROM mk_knowledge_audit_events').get() as { n: number }).n,
    acc: (db.prepare('SELECT COUNT(*) n FROM mobile_device_accessory_requirements').get() as { n: number }).n,
  };
  svc(db).getKnowledgeIntegritySummary({ profileId });
  svc(db).getKnowledgeIntegritySummary();          // global scope too
  svc(db).getDeviceKnowledge360({ profileId });
  const after = {
    prov: (db.prepare('SELECT COUNT(*) n FROM mk_fact_provenance').get() as { n: number }).n,
    claims: (db.prepare('SELECT COUNT(*) n FROM mk_extracted_claims').get() as { n: number }).n,
    audit: (db.prepare('SELECT COUNT(*) n FROM mk_knowledge_audit_events').get() as { n: number }).n,
    acc: (db.prepare('SELECT COUNT(*) n FROM mobile_device_accessory_requirements').get() as { n: number }).n,
  };
  assert.deepEqual(after, before);
});

// ─────────────────────────────────────────────────────── Assistant safe read contract (no fallback)
test('MKI16E-20 assistant facts return ONLY is_current=1 + approved claim', () => {
  const db = freshDb();
  const { modelId, profileId } = seedDevice(db);
  const d = seedSourceJobDoc(db);
  publishFact(db, d, { modelId, profileId, entityKind: 'device_profile', fieldKey: 'battery_mah', valueRaw: '5000', unit: 'mAh' });
  const r = svc(db).getAssistantDeviceFacts({ profileId });
  assert.equal(r.resolved, true);
  assert.equal(r.facts.length, 1);
  assert.equal(r.facts[0].fieldKey, 'battery_mah');
  assert.equal(r.contract.source, 'governed_provenance_is_current_only');
  assert.equal(r.contract.fallbackToApprovedClaimWithoutProvenance, false);
  assert.equal(r.contract.fallbackToFirstLegacyRow, false);
  assert.equal(r.contract.includesRetiredFacts, false);
});

test('MKI16E-21 assistant does NOT fall back to an approved claim that has NO provenance', () => {
  const db = freshDb();
  const { modelId, profileId } = seedDevice(db);
  const d = seedSourceJobDoc(db);
  // approved claim, but NO provenance row published for it
  seedClaim(db, d, { fieldKey: 'charging_watts', valueRaw: '25', status: 'approved', resolvedDeviceModelId: modelId });
  const r = svc(db).getAssistantDeviceFacts({ profileId });
  assert.equal(r.facts.length, 0);
});

test('MKI16E-22 assistant does NOT fall back to the first legacy accessory row', () => {
  const db = freshDb();
  const { profileId } = seedDevice(db);
  seedAccessoryRow(db, profileId, { key: 'connector_type', value: 'usb_c', status: 'active' });   // legacy, no provenance
  const r = svc(db).getAssistantDeviceFacts({ profileId });
  assert.equal(r.facts.find((f) => f.fieldKey === 'connector_type'), undefined);
});

test('MKI16E-23 assistant excludes a fact whose current provenance is backed by a rejected claim', () => {
  const db = freshDb();
  const { modelId, profileId } = seedDevice(db);
  const d = seedSourceJobDoc(db);
  const c = seedClaim(db, d, { fieldKey: 'battery_mah', valueRaw: '5000', status: 'rejected', resolvedDeviceModelId: modelId });
  db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current) VALUES (?, 'device_profile', ?, 'battery_mah', ?, 1, 'r', ?, 1)`).run(crypto.randomUUID(), profileId, c, iso);
  const r = svc(db).getAssistantDeviceFacts({ profileId });
  assert.equal(r.facts.length, 0);   // rejected claim is not a governed truth even with a provenance row
});

test('MKI16E-24 assistant unknown device -> resolved:false, no facts', () => {
  const db = freshDb();
  const r = svc(db).getAssistantDeviceFacts({ deviceModelId: crypto.randomUUID() });
  assert.equal(r.resolved, false);
  assert.equal(r.facts.length, 0);
});

test('MKI16E-25 assistant returns accessory + device facts together when both are governed', () => {
  const db = freshDb();
  const { modelId, profileId } = seedDevice(db);
  const d = seedSourceJobDoc(db);
  publishFact(db, d, { modelId, profileId, entityKind: 'device_profile', fieldKey: 'battery_mah', valueRaw: '5000' });
  publishFact(db, d, { modelId, profileId, entityKind: 'accessory_fact', fieldKey: 'connector_type', valueRaw: 'USB-C', valueNorm: 'usb_c' });
  const r = svc(db).getAssistantDeviceFacts({ profileId });
  assert.equal(r.facts.length, 2);
  assert.deepEqual(new Set(r.facts.map((f) => f.fieldKey)), new Set(['battery_mah', 'connector_type']));
});
