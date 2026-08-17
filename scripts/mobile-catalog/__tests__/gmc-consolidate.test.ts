// GMC — Samsung V1 consolidation tests (fixtures). Deterministic de-dup, device-scoped resolution, family/network +
// region + fold/flip isolation, evidence-lock requirement, conflict preservation (no last-write-wins), and the six
// import-readiness classes incl. identity-only + documented-gap exclusion.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seriesOf, dedupKey, dedupeDevices, detectIdentityConflicts, classifyReadiness, importPreviewEligible, type UnifiedDevice } from '../gmc-consolidate.js';

const base = (o: Partial<UnifiedDevice> = {}): UnifiedDevice => ({ brand: 'Samsung', commercialModel: 'Galaxy A56 5G', series: 'A', foldType: 'none', family: 'SM-A566B', network: '5G', region: 'Egypt', deviceId: 'dev_a56', specCount: 22, approvedCount: 18, reviewCount: 6, missingCount: 2, conflictCount: 0, hasEvidence: true, allApprovalsLocked: true, identityConfirmed: true, sourceWave: 'a', ...o });

test('01 seriesOf maps SM-A/S/M/E/F correctly', () => {
  assert.equal(seriesOf('SM-A566B', 'Galaxy A56 5G'), 'A');
  assert.equal(seriesOf('SM-S928B', 'Galaxy S24 Ultra'), 'S');
  assert.equal(seriesOf('SM-M356B', 'Galaxy M35 5G'), 'M');
  assert.equal(seriesOf('SM-E556B', 'Galaxy F55 5G'), 'F');
  assert.equal(seriesOf('SM-F956B', 'Galaxy Z Fold6'), 'Z');
});
test('02 dedup key separates 4G/5G and Fold/Flip (different family -> different key)', () => {
  assert.notEqual(dedupKey(base({ family: 'SM-A145', network: '4G' })), dedupKey(base({ family: 'SM-A146', network: '5G' })));
  assert.notEqual(dedupKey(base({ commercialModel: 'Galaxy Z Fold6', family: 'SM-F956' })), dedupKey(base({ commercialModel: 'Galaxy Z Flip6', family: 'SM-F741' })));
});
test('03 region variant isolation: same model, different region -> distinct key', () => {
  assert.notEqual(dedupKey(base({ region: 'Egypt' })), dedupKey(base({ region: 'Levant' })));
});
test('04 deterministic de-dup: an identical-key duplicate collapses to one (first kept, no LWW)', () => {
  const r = dedupeDevices([base({ deviceId: 'first', approvedCount: 18 }), base({ deviceId: 'second', approvedCount: 99 })]);
  assert.equal(r.unique.length, 1); assert.equal(r.unique[0].deviceId, 'first'); assert.equal(r.unique[0].approvedCount, 18);   // NOT overwritten by 99
  assert.equal(r.duplicates.length, 1);
});
test('05 same commercial identity + different family (same network+region) is a REACHABLE preserved conflict', () => {
  // hardened two-level identity: conflict detection groups on the commercial identity (fold_type/family/network/region
  // excluded), so a family disagreement under one marketing model is now reachable and preserved (never merged).
  const a = base({ deviceId: 'a', family: 'SM-A566B' });
  const b = base({ deviceId: 'b', family: 'SM-A567X' });
  const conflicts = detectIdentityConflicts([a, b]);
  assert.equal(conflicts.filter((c) => c.type === 'family_disagreement').length, 1);
  // and the de-dup keeps BOTH records (different recordKey via family) — no last-write-wins
  const r = dedupeDevices([a, b]); assert.equal(r.unique.length, 2);
});
test('06 same commercial identity + 4G/5G network disagreement is a REACHABLE network_generation_collision', () => {
  const a = base({ deviceId: 'a', family: 'SM-A566B', network: '5G' });
  const b = base({ deviceId: 'b', family: 'SM-A566B', network: '4G' });
  // same family stem, contradictory network under one commercial model -> ambiguous identity, preserved as a conflict
  const conflicts = detectIdentityConflicts([a, b]);
  assert.equal(conflicts.filter((c) => c.type === 'network_generation_collision').length, 1);
  const r = dedupeDevices([a, b]); assert.equal(r.duplicates.length, 0);   // different network -> distinct records
});
test('07 readiness: a fully-approved evidence-locked device is READY_FOR_IMPORT_PREVIEW', () => {
  assert.equal(classifyReadiness(base()), 'READY_FOR_IMPORT_PREVIEW');
});
test('08 readiness: identity but zero specs -> IDENTITY_ONLY (not ready)', () => {
  assert.equal(classifyReadiness(base({ specCount: 0, approvedCount: 0, hasEvidence: false })), 'IDENTITY_ONLY');
});
test('09 readiness: unconfirmed identity -> DOCUMENTED_GAP', () => {
  assert.equal(classifyReadiness(base({ identityConfirmed: false })), 'DOCUMENTED_GAP');
});
test('10 readiness: any conflict -> BLOCKED_CONFLICT (preserved, not resolved)', () => {
  assert.equal(classifyReadiness(base({ conflictCount: 1 })), 'BLOCKED_CONFLICT');
});
test('11 readiness: specs but zero approved -> REVIEW_REQUIRED', () => {
  assert.equal(classifyReadiness(base({ approvedCount: 0 })), 'REVIEW_REQUIRED');
});
test('12 import-preview eligibility requires evidence + approved field + locks + no conflict', () => {
  assert.ok(importPreviewEligible(base()).eligible);
  assert.ok(importPreviewEligible(base({ allApprovalsLocked: false })).blockers.includes('approval_without_lock'));
  assert.ok(importPreviewEligible(base({ approvedCount: 0 })).blockers.includes('no_approved_field'));
  assert.ok(importPreviewEligible(base({ hasEvidence: false })).blockers.includes('no_evidence'));
  assert.ok(importPreviewEligible(base({ conflictCount: 2 })).blockers.includes('has_conflict'));
});
test('13 an identity-only device is excluded from import preview', () => {
  const d = base({ specCount: 0, approvedCount: 0, hasEvidence: false });
  assert.notEqual(classifyReadiness(d), 'READY_FOR_IMPORT_PREVIEW');
  assert.ok(!importPreviewEligible(d).eligible);
});
