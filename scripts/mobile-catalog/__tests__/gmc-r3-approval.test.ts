// GMC-2A-R3 — offline tests for the Batch 1 human approval lock + Batch 2 readiness. Proves the approved field set is
// closed, battery/weight need deterministic label binding, approval IDs are deterministic, any drift invalidates a
// lock, the A16 "Up to 15" row is excluded (never a field / compatibility fact), chipset/charging stay unapproved,
// nothing is production-approved, and the Batch 2 audit hardcodes no model code and needs a human scope decision.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BATCH1_MODELS } from '../gmc-batch1-config.js';
import { APPROVED_BATCH1_FIELDS, BATCH1_LABEL_UNIT_FIELDS, A16_AMBIGUOUS_DECISION, isApprovedBatch1Field, isAmbiguousBatteryRow, buildBatchApproval, revalidateBatchApproval, type BatchApprovalInput } from '../gmc-batch-approval.js';
import { bindUnitFromLabel } from '../gmc-approval.js';
import { classifyChipset } from '../gmc-chipset.js';
import { classifyChargingWattage } from '../gmc-normalize.js';
import { mergeField } from '../gmc-merge.js';
import { OPTION_A, OPTION_B, recommendBatch2 } from '../gmc-batch2-readiness.js';

const IN = (o: Partial<BatchApprovalInput> = {}): BatchApprovalInput => ({ batchId: 'gmc2a_batch1', deviceId: 'dev_a56', variantId: 'var_1', baseModelCode: 'SM-A566B', fieldKey: 'weight_g', rawLabel: 'الوزن (جم)', rawValue: '198', normalizedValue: '198', unit: 'g', unitSource: 'field_label', normalizationMethod: 'deterministic_label_value_pair', sourceId: 'src_1', evidenceId: 'ev_1', sourceUrl: 'https://www.samsung.com/eg/x/', pageRole: 'product_page', sectionLabel: 'specifications', domLocation: 'rendered_spec_table', sourceContentHash: 'HASHc0', evidenceHash: 'HASHe0', ...o });

test('01 exactly three Batch 1 devices with the expected base codes', () => {
  assert.equal(BATCH1_MODELS.length, 3);
  assert.deepEqual(BATCH1_MODELS.map((m) => m.modelCodeHint), ['SM-A566B', 'SM-A366B', 'SM-A166E']);
});
test('02 A56 identity preserved', () => assert.ok(BATCH1_MODELS.some((m) => m.modelCodeHint === 'SM-A566B' && m.region === 'Egypt')));
test('03 A36 identity preserved', () => assert.ok(BATCH1_MODELS.some((m) => m.modelCodeHint === 'SM-A366B' && m.region === 'Egypt')));
test('04 A16 SM-A166E preserved (Levant regional 5G base)', () => assert.ok(BATCH1_MODELS.some((m) => m.modelCodeHint === 'SM-A166E' && m.region === 'Levant')));

test('05 battery approval requires deterministic label binding', () => {
  assert.ok(BATCH1_LABEL_UNIT_FIELDS.includes('battery_mah'));
  assert.ok(bindUnitFromLabel('قدرة البطارية (مللي أمبير/ساعة، نموذجية)', '5000', 'mAh', ['mah', 'مللي أمبير']).bound);
});
test('06 weight approval requires deterministic label binding', () => {
  assert.ok(BATCH1_LABEL_UNIT_FIELDS.includes('weight_g'));
  assert.ok(bindUnitFromLabel('الوزن (جم)', '198', 'g', ['g', 'جم']).bound);
});
test('07 ambiguous battery binding rejected (runtime, not mAh)', () => {
  assert.ok(isAmbiguousBatteryRow('battery_mah', 'Up to 15'));
  assert.ok(!isAmbiguousBatteryRow('battery_mah', '5000'));
  assert.ok(!bindUnitFromLabel('Battery', 'Up to 15', 'mAh', ['mah']).bound);
});
test('08 approval ID is deterministic (no timestamp / UUID)', () => {
  assert.equal(buildBatchApproval(IN()).approvalId, buildBatchApproval(IN()).approvalId);
  assert.ok(buildBatchApproval(IN()).approvalId.startsWith('appr_'));
});
test('09 evidence hash is carried into the lock', () => {
  const a = buildBatchApproval(IN()); assert.equal(a.evidenceHash, 'HASHe0'); assert.ok(a.fieldValueHash.length === 64);
});
test('10 value drift invalidates the approval', () => {
  const a = buildBatchApproval(IN());
  const r = revalidateBatchApproval(a, { normalizedValue: '999', unit: 'g', evidenceHash: 'HASHe0', sourceContentHash: 'HASHc0', deviceId: 'dev_a56', sourceUrl: 'https://www.samsung.com/eg/x/' });
  assert.equal(r.state, 'stale_human_approval'); assert.ok(r.drift.includes('value_drift'));
});
test('11 source drift invalidates the approval', () => {
  const a = buildBatchApproval(IN());
  assert.ok(revalidateBatchApproval(a, { normalizedValue: '198', unit: 'g', evidenceHash: 'HASHe0', sourceContentHash: 'X', deviceId: 'dev_a56', sourceUrl: 'https://www.samsung.com/eg/x/' }).drift.includes('source_content_hash_drift'));
  assert.ok(revalidateBatchApproval(a, { normalizedValue: '198', unit: 'g', evidenceHash: 'HASHe0', sourceContentHash: 'HASHc0', deviceId: 'dev_a56', sourceUrl: 'https://evil/' }).drift.includes('source_url_drift'));
});
test('12 A56 chipset stays review-only (unlabeled marketing name)', () => {
  assert.equal(classifyChipset({ marketingText: 'Powered by Exynos 1580' }).state, 'official_marketing_candidate');
  assert.ok(!isApprovedBatch1Field('chipset'));
});
test('13 A36 chipset stays missing (only CPU frequency present)', () => assert.equal(classifyChipset({ label: 'المعالج', value: '2.9GHz, 2.6GHz' }).state, 'cpu_frequency_only'));
test('14 A16 chipset stays missing (nothing labeled)', () => assert.equal(classifyChipset({}).state, 'missing'));
test('15 A16 "Up to 15" is excluded from the approved set', () => {
  assert.ok(!isApprovedBatch1Field('battery_runtime'));
  assert.ok(isAmbiguousBatteryRow('battery_mah', 'Up to 15'));
});
test('16 the ambiguous row is not answerable / not production / not a compatibility fact', () => {
  assert.equal(A16_AMBIGUOUS_DECISION.productionEligible, false);
  assert.equal(A16_AMBIGUOUS_DECISION.answerEligible, false);
  assert.equal(A16_AMBIGUOUS_DECISION.semanticSubject, null);
  assert.equal(A16_AMBIGUOUS_DECISION.unit, null);
  assert.equal(A16_AMBIGUOUS_DECISION.recommendation, 'keep_review_only');
});
test('17 charging maximum is not approvable (not in the approved set)', () => assert.ok(!isApprovedBatch1Field('device_maximum_charging_wattage')));
test('18 no min_wattage is ever produced', () => {
  for (const ctx of [{}, { mentionsCharger: true }, { mentionsDevice: true }]) assert.notEqual(classifyChargingWattage('25W', ctx).semanticGroup, 'min_wattage');
});
test('19 approvals are never automatic — an unknown field never approves', () => {
  const a = buildBatchApproval(IN({ fieldKey: 'made_up_field' }));
  assert.ok(revalidateBatchApproval(a, { normalizedValue: a.normalizedValue, unit: a.unit, evidenceHash: a.evidenceHash, sourceContentHash: a.sourceContentHash, deviceId: a.deviceId, sourceUrl: a.sourceUrl }).drift.includes('unknown_field_key'));
});
test('20 every approval is research-only (production_db_approved=false)', () => {
  assert.equal(buildBatchApproval(IN()).productionDbApproved, false);
  assert.equal(buildBatchApproval(IN()).approvalScope, 'research_dataset_only');
});
test('21 the approved field set is closed at four fields (12 approvals across 3 devices)', () => {
  assert.equal(APPROVED_BATCH1_FIELDS.length, 4);
  assert.deepEqual([...APPROVED_BATCH1_FIELDS], ['battery_mah', 'weight_g', 'connector_type', 'usb_standard']);
});
test('22 an approved field always carries an evidence id + hash', () => {
  const a = buildBatchApproval(IN()); assert.ok(a.evidenceId && a.evidenceHash && a.sourceContentHash);
});
test('23 review-only fields (chipset/charging) are separated from the approved set', () => {
  for (const f of ['chipset', 'device_maximum_charging_wattage']) assert.ok(!isApprovedBatch1Field(f));
});
test('24 missing stays missing (an absent field is never fabricated into an approval)', () => assert.ok(!isApprovedBatch1Field('display_peak_brightness_nits')));
test('25 a same-identity conflict is preserved (never auto-resolved on approval)', () => {
  assert.equal(mergeField([{ normalizedValue: '5000', region: 'Egypt', sku: 'A', pageRole: 'p', identityMatch: true }, { normalizedValue: '4900', region: 'Egypt', sku: 'A', pageRole: 'p', identityMatch: true }]).state, 'official_conflict');
});
test('26 Batch 2 readiness hardcodes NO model code (resolved later, never guessed)', () => {
  for (const r of [...OPTION_A, ...OPTION_B]) assert.doesNotMatch(JSON.stringify(r), /SM-[A-Z]\d{3}/);
});
test('27 Batch 2 recommendation is Option A and requires a human scope decision', () => {
  const rec = recommendBatch2();
  assert.equal(rec.option, 'A'); assert.equal(rec.requiresHumanScopeSelection, true);
  assert.deepEqual(OPTION_A.map((r) => r.commercialName), ['Galaxy A26 5G', 'Galaxy A06 5G']);
});
test('28 Batch 2 audit covers two DIFFERENT tiers (not another A55/A56 near-duplicate)', () => {
  const tiers = new Set(OPTION_A.map((r) => r.tier)); assert.ok(tiers.size >= 2);
});
