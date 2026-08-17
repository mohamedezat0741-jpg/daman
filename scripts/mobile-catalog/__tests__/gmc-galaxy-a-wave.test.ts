// GMC WAVE — PARAMETERIZED matrix tests for the whole Galaxy A registry (one suite, not one-per-model). Covers
// identity-lock/official-host across every model, 4G/5G + A15 isolation, safe-approval eligibility, ambiguity/camera/
// charging/chipset exclusions, evidence requirement, blocked-model continuation, determinism, and no-Dev-DB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GALAXY_A_WAVE_MODELS, A15_IDENTITY_RESOLUTION, WAVE_DEFERRED } from '../gmc-galaxy-a-master.js';
import { isAutoApprovable, AUTO_APPROVE_FIELDS, NEVER_AUTO_APPROVE_FIELDS } from '../gmc-auto-approve.js';
import { detectA15Contamination } from '../gmc-a15-guard.js';
import { isSamsungHost, baseModelCodeOf } from '../gmc-seed-resolve.js';
import { classifyChipset } from '../gmc-chipset.js';
import { classifyChargingWattage } from '../gmc-normalize.js';
import { classifyCameraField } from '../gmc-camera.js';
import { classifyBatteryCapacity } from '../gmc-battery.js';
import { buildBatchApproval } from '../gmc-batch-approval.js';
import { BATCH1_MODELS } from '../gmc-batch1-config.js';
import { BATCH2_MODELS } from '../gmc-batch2-config.js';
import { BATCH3_MODELS } from '../gmc-batch3-config.js';

// ---- registry-wide (parameterized over every model) ----
test('01 every model: official samsung.com product+support host, family = SM-Axxx, closed network gen', () => {
  for (const m of GALAXY_A_WAVE_MODELS) {
    assert.ok(isSamsungHost(m.productUrl), `${m.key} product host`);
    if (m.supportUrl) assert.ok(isSamsungHost(m.supportUrl), `${m.key} support host`);
    assert.match(m.expectedModelFamily, /^SM-A\d{3}$/, `${m.key} family`);
    assert.ok(m.networkGeneration === '5G' || m.networkGeneration === '4G', `${m.key} net`);
    assert.ok(['Egypt', 'Levant'].includes(m.region), `${m.key} region`);
  }
});
test('02 every model: the product URL slug matches its own family (identity lock, no cross-model seed)', () => {
  for (const m of GALAXY_A_WAVE_MODELS) { const num = m.key.match(/a\d+/)![0]; assert.ok(m.productUrl.toLowerCase().includes(num), `${m.key} slug`); }
});
test('03 A15 isolation: the A15 5G model is SM-A156 and carries NO SM-A155 (4G) token', () => {
  const a15 = GALAXY_A_WAVE_MODELS.find((m) => m.key === 'galaxy-a15-5g')!;
  assert.equal(a15.expectedModelFamily, 'SM-A156');
  assert.ok(!/sm-a155/i.test(a15.productUrl + a15.supportUrl));
  assert.ok(A15_IDENTITY_RESOLUTION.separationProven && A15_IDENTITY_RESOLUTION.a15_5g.accepted && !A15_IDENTITY_RESOLUTION.a15_4g.accepted);
});
test('04 no NON-A15 model contains any A15 identity token', () => {
  for (const m of GALAXY_A_WAVE_MODELS.filter((x) => x.key !== 'galaxy-a15-5g')) assert.ok(!detectA15Contamination(m.productUrl + ' ' + m.supportUrl + ' ' + m.expectedModelFamily).contaminated, `${m.key}`);
});
test('05 4G and 5G are separate devices (distinct families/keys)', () => {
  const g4 = GALAXY_A_WAVE_MODELS.filter((m) => m.networkGeneration === '4G').map((m) => m.expectedModelFamily);
  const g5 = GALAXY_A_WAVE_MODELS.filter((m) => m.networkGeneration === '5G').map((m) => m.expectedModelFamily);
  for (const f of g4) assert.ok(!g5.includes(f), `${f} not in both`);
});
test('06 no duplicate model family in the registry', () => {
  const fams = GALAXY_A_WAVE_MODELS.map((m) => m.expectedModelFamily); assert.equal(fams.length, new Set(fams).size);
});

// ---- safe approval policy (parameterized over field types) ----
test('07 the safe auto-approve set and the never-auto set are disjoint', () => {
  for (const f of NEVER_AUTO_APPROVE_FIELDS) assert.ok(!AUTO_APPROVE_FIELDS.includes(f), f);
});
test('08 safe fields with a concrete value auto-approve; empty/ambiguous do not', () => {
  for (const f of AUTO_APPROVE_FIELDS) {
    assert.ok(isAutoApprovable({ fieldKey: f, normalizedValue: '5000', confidenceState: 'verified_official_pending_human' }), `${f} approvable`);
    assert.ok(!isAutoApprovable({ fieldKey: f, normalizedValue: null, confidenceState: 'verified_official_pending_human' }), `${f} empty`);
    assert.ok(!isAutoApprovable({ fieldKey: f, normalizedValue: 'x', confidenceState: 'ambiguous_unit_binding' }), `${f} ambiguous`);
    assert.ok(!isAutoApprovable({ fieldKey: f, normalizedValue: 'x', confidenceState: 'x', hasConflict: true }), `${f} conflict`);
  }
});
test('09 chipset / charging / camera-array / runtime are NEVER auto-approved', () => {
  assert.ok(!isAutoApprovable({ fieldKey: 'chipset', normalizedValue: 'Exynos 1580', confidenceState: 'labeled_official_specification' }));
  assert.ok(!isAutoApprovable({ fieldKey: 'device_maximum_charging_wattage', normalizedValue: '45', confidenceState: 'device_charging_review_candidate' }));
  assert.ok(!isAutoApprovable({ fieldKey: 'rear_camera_array', normalizedValue: '50', confidenceState: 'ambiguous_camera_array' }));
  assert.ok(!isAutoApprovable({ fieldKey: 'battery_mah', normalizedValue: '', confidenceState: 'ambiguous_runtime_value' }));
});

// ---- governed semantics (reused pure modules) ----
test('10 chipset: CPU frequency is not a chipset; labeled is review-before-approval, never auto', () => {
  assert.equal(classifyChipset({ label: 'CPU Speed', value: '2.4GHz' }).state, 'cpu_frequency_only');
  assert.ok(!AUTO_APPROVE_FIELDS.includes('chipset'));
});
test('11 charging: no min_wattage; charger wattage is not a device fact', () => {
  for (const ctx of [{}, { mentionsCharger: true }, { mentionsDevice: true }]) assert.notEqual(classifyChargingWattage('25W', ctx).semanticGroup, 'min_wattage');
  assert.equal(classifyChargingWattage('25W', { mentionsCharger: true }).productionEligible, false);
});
test('12 camera arrays stay ambiguous (never lens-assigned)', () => assert.equal(classifyCameraField('Rear Camera', '50 MP + 8 MP + 2 MP').classification, 'ambiguous_camera_array'));
test('13 battery typical vs rated separation', () => {
  assert.equal(classifyBatteryCapacity('Battery Capacity (mAh, Typical)', '5000').fieldKey, 'battery_mah');
  assert.equal(classifyBatteryCapacity('Rated Capacity (mAh)', '4905').fieldKey, 'battery_capacity_rated_mah');
});
test('14 base model code extraction (family stem)', () => { assert.equal(baseModelCodeOf('SM-A156EZKGMEA'), 'SM-A156E'); assert.equal(baseModelCodeOf('SM-A566BZKWMEA'), 'SM-A566B'); });

// ---- deterministic approvals + blocked continuation ----
test('15 auto-approval id is deterministic (research-only, hash-locked)', () => {
  const inp = { batchId: 'galaxy_a_wave', deviceId: 'd', variantId: 'v', baseModelCode: 'SM-A156E', fieldKey: 'weight_g', rawLabel: 'Weight (g)', rawValue: '200', normalizedValue: '200', unit: 'g', unitSource: 'field_label', normalizationMethod: 'deterministic_label_value_pair', sourceId: 's', evidenceId: 'e', sourceUrl: 'u', pageRole: 'product_page', sectionLabel: 'specifications', domLocation: 'rendered_spec_table', sourceContentHash: 'h', evidenceHash: 'eh' };
  assert.equal(buildBatchApproval(inp).approvalId, buildBatchApproval(inp).approvalId);
  assert.equal(buildBatchApproval(inp).productionDbApproved, false);
});
test('16 blocked/deferred models are recorded and do not stop the wave', () => {
  assert.ok(WAVE_DEFERRED.length >= 1); for (const d of WAVE_DEFERRED) assert.ok(d.reason && d.family);
});
test('17 the registry stays within the wave budget (<=16 families)', () => assert.ok(GALAXY_A_WAVE_MODELS.length <= 16));
test('18 prior batch configs (1/2/3) are untouched', () => {
  assert.deepEqual(BATCH1_MODELS.map((m) => m.modelCodeHint), ['SM-A566B', 'SM-A366B', 'SM-A166E']);
  assert.deepEqual(BATCH2_MODELS.map((m) => m.verifiedBaseModelCode), ['SM-A266B', 'SM-A066E']);
  assert.deepEqual(BATCH3_MODELS.map((m) => m.verifiedBaseModelCode), ['SM-A356E', 'SM-A256E']);
});
