// GMC-2B-R3 — offline tests for the Batch 2 approval lock, duplicate-evidence resolution, camera ambiguity, and
// Batch 3 readiness. Proves the approved set is closed, battery/weight need deterministic binding, approval IDs are
// deterministic, drift (value/source/4G) invalidates, the A06 duplicate collapses to ONE canonical fact, camera
// arrays stay ambiguous, chipset/charging stay unapproved, nothing is production-approved, and Batch 3 guesses no code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BATCH2_MODELS } from '../gmc-batch2-config.js';
import { BATCH1_MODELS } from '../gmc-batch1-config.js';
import { APPROVED_BATCH2_FIELDS, BATCH2_LABEL_UNIT_FIELDS, isApprovedBatch2Field, buildBatch2Approval, revalidateBatch2Approval } from '../gmc-batch2-approval.js';
import { classifyDuplicateEvidence, resolveCanonical, type EvidenceRef } from '../gmc-duplicate-evidence.js';
import { bindUnitFromLabel } from '../gmc-approval.js';
import { classifyChipset } from '../gmc-chipset.js';
import { classifyChargingWattage } from '../gmc-normalize.js';
import { classifyCameraField } from '../gmc-camera.js';
import { BATCH3_CANDIDATES, recommendBatch3 } from '../gmc-batch3-readiness.js';

const IN = (o = {}) => ({ batchId: 'gmc2b_batch2', deviceId: 'dev_a26', variantId: 'v1', baseModelCode: 'SM-A266B', fieldKey: 'weight_g', rawLabel: 'الوزن (جم)', rawValue: '200', normalizedValue: '200', unit: 'g', unitSource: 'field_label', normalizationMethod: 'deterministic_label_value_pair', sourceId: 's1', evidenceId: 'e1', sourceUrl: 'https://www.samsung.com/eg/x/', pageRole: 'product_page', sectionLabel: 'specifications', domLocation: 'rendered_spec_table', sourceContentHash: 'HC', evidenceHash: 'HE', ...o });
const ref = (o: Partial<EvidenceRef>): EvidenceRef => ({ deviceId: 'dev_a06', fieldKey: 'battery_mah', rawValue: '5000', normalizedValue: '5000', unit: 'mAh', semanticLabel: 'Battery Capacity (mAh, Typical)', sourceUrl: 'u', evidenceHash: 'h1', domLocation: 'rendered_spec_table', sourceContentHash: 'c', ...o });

test('01 exactly A26 and A06 in Batch 2', () => assert.deepEqual(BATCH2_MODELS.map((m) => m.commercialName), ['Galaxy A26 5G', 'Galaxy A06 5G']));
test('02 A26 SM-A266B preserved', () => assert.equal(BATCH2_MODELS[0].verifiedBaseModelCode, 'SM-A266B'));
test('03 A06 SM-A066E preserved', () => assert.equal(BATCH2_MODELS[1].verifiedBaseModelCode, 'SM-A066E'));
test('04 SM-A065F absent from Batch 2 config', () => { for (const m of BATCH2_MODELS) assert.ok(!JSON.stringify(m).includes('A065')); });
test('05 battery binding required', () => { assert.ok(BATCH2_LABEL_UNIT_FIELDS.includes('battery_mah')); assert.ok(bindUnitFromLabel('Battery Capacity (mAh, Typical)', '5000', 'mAh', ['mah']).bound); });
test('06 weight binding required', () => assert.ok(bindUnitFromLabel('الوزن (جم)', '200', 'g', ['g', 'جم']).bound));
test('07 ambiguous binding rejected', () => assert.ok(!bindUnitFromLabel('Battery', 'Up to 17', 'mAh', ['mah']).bound));
test('08 approval ID deterministic', () => assert.equal(buildBatch2Approval(IN()).approvalId, buildBatch2Approval(IN()).approvalId));
test('09 evidence hash locked into the approval', () => assert.equal(buildBatch2Approval(IN()).evidenceHash, 'HE'));
test('10 source drift invalidates approval', () => {
  const a = buildBatch2Approval(IN());
  assert.ok(revalidateBatch2Approval(a, { normalizedValue: '200', unit: 'g', evidenceHash: 'HE', sourceContentHash: 'X', deviceId: 'dev_a26', sourceUrl: 'https://www.samsung.com/eg/x/' }).drift.includes('source_content_hash_drift'));
});
test('11 value drift invalidates approval', () => {
  const a = buildBatch2Approval(IN());
  assert.equal(revalidateBatch2Approval(a, { normalizedValue: '999', unit: 'g', evidenceHash: 'HE', sourceContentHash: 'HC', deviceId: 'dev_a26', sourceUrl: 'https://www.samsung.com/eg/x/' }).state, 'stale_human_approval');
});
test('12 A06 battery duplicate collapses to ONE canonical spec', () => {
  const rows = [ref({ evidenceHash: 'h1', semanticLabel: 'Battery Capacity (mAh, Typical)', normalizedValue: '5000' }), ref({ evidenceHash: 'h2', semanticLabel: 'Battery', normalizedValue: null })];
  const r = resolveCanonical(rows);
  assert.ok(r.canonical); assert.equal(r.canonical!.normalizedValue, '5000'); assert.equal(r.conflict, false);
});
test('13 exact duplicate evidence classified', () => assert.equal(classifyDuplicateEvidence(ref({ evidenceHash: 'same' }), ref({ evidenceHash: 'same' })).state, 'exact_duplicate_evidence'));
test('14 complementary official evidence classified (distinct rows agree)', () => assert.equal(classifyDuplicateEvidence(ref({ evidenceHash: 'h1' }), ref({ evidenceHash: 'h2' })).state, 'complementary_official_evidence'));
test('15 differing semantic subjects are not merged (runtime vs capacity)', () => assert.equal(classifyDuplicateEvidence(ref({ evidenceHash: 'h1', semanticLabel: 'Battery Capacity (mAh)' }), ref({ evidenceHash: 'h2', semanticLabel: 'Video runtime up to 17 hours', rawValue: 'Up to 17', normalizedValue: null })).state, 'separate_semantic_fact'));
test('16 conflicting values are not merged', () => assert.equal(classifyDuplicateEvidence(ref({ evidenceHash: 'h1', normalizedValue: '5000' }), ref({ evidenceHash: 'h2', normalizedValue: '4900', rawValue: '4900' })).state, 'conflicting_evidence'));
test('17 a multi-lens camera array stays ambiguous', () => assert.equal(classifyCameraField('Rear Camera (multiple)', '50 MP + 8 MP + 2 MP').classification, 'ambiguous_camera_array'));
test('18 camera array values are not assigned to lens fields', () => {
  const c = classifyCameraField('Rear Camera (multiple)', '50 MP + 2 MP');
  assert.equal(c.fieldKey, null); assert.equal(c.productionEligible, false);
});
test('19 A26 chipset is not auto-approved', () => { assert.ok(!isApprovedBatch2Field('chipset')); assert.equal(classifyChipset({ marketingText: 'Exynos 1380' }).state, 'official_marketing_candidate'); });
test('20 A06 chipset missing (nothing labeled)', () => assert.equal(classifyChipset({}).state, 'missing'));
test('21 charging maximum is not approvable', () => assert.ok(!isApprovedBatch2Field('device_maximum_charging_wattage')));
test('22 no min_wattage ever', () => { for (const ctx of [{}, { mentionsCharger: true }, { mentionsDevice: true }]) assert.notEqual(classifyChargingWattage('25W', ctx).semanticGroup, 'min_wattage'); });
test('23 every approval is research-only (production_db_approved=false)', () => { const a = buildBatch2Approval(IN()); assert.equal(a.productionDbApproved, false); assert.equal(a.approvalScope, 'research_dataset_only'); });
test('24 approved field always carries an evidence id + hash', () => { const a = buildBatch2Approval(IN()); assert.ok(a.evidenceId && a.evidenceHash); });
test('25 review-only fields (chipset/charging) separated from the approved set', () => { for (const f of ['chipset', 'device_maximum_charging_wattage']) assert.ok(!isApprovedBatch2Field(f)); });
test('26 missing stays missing (absent field never approved)', () => assert.ok(!isApprovedBatch2Field('display_peak_brightness_nits')));
test('27 the approved set is the closed four fields', () => assert.deepEqual([...APPROVED_BATCH2_FIELDS], ['battery_mah', 'weight_g', 'connector_type', 'usb_standard']));
test('28 an A06 4G source drift is caught (SM-A065 contamination)', () => {
  const a = buildBatch2Approval(IN({ deviceId: 'dev_a06', baseModelCode: 'SM-A066E' }));
  assert.ok(revalidateBatch2Approval(a, { normalizedValue: '200', unit: 'g', evidenceHash: 'HE', sourceContentHash: 'HC', deviceId: 'dev_a06', sourceUrl: 'https://www.samsung.com/levant/x/sm-a065fzkgmea/' }).drift.includes('a06_4g_contamination'));
});
test('29 Batch 3 readiness hardcodes no model code', () => { for (const r of BATCH3_CANDIDATES) assert.doesNotMatch(JSON.stringify(r), /SM-[A-Z]\d{3}/); });
test('30 Batch 3 recommended order is A35 -> A25 -> A15 and needs a human decision', () => {
  const rec = recommendBatch3();
  assert.deepEqual(rec.order, ['Galaxy A35 5G', 'Galaxy A25 5G', 'Galaxy A15 5G']); assert.equal(rec.requiresHumanScopeSelection, true);
});
test('31 A15 carries the highest 4G/5G identity risk (separation gate matters)', () => {
  const a15 = BATCH3_CANDIDATES.find((r) => r.commercialName === 'Galaxy A15 5G')!;
  assert.equal(a15.fourGfiveGIdentityRisk, 'high');
});
test('32 Batch 1 config unchanged', () => assert.deepEqual(BATCH1_MODELS.map((m) => m.modelCodeHint), ['SM-A566B', 'SM-A366B', 'SM-A166E']));
