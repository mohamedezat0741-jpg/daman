// GMC-2C-R2 — offline tests for Batch 3 live extraction governance (no network/browser/Dev DB). Covers locked-seed-
// only, Batch 1/2 untouched, A35/A25 identity, the A15 exclusion (never a target, never fetched, never extracted),
// variant rules, page roles, label/value binding, battery typical/rated, connector/USB, charging + chipset governance,
// multi-lens camera ambiguity, evidence requirement, conflict/missing preservation, and deterministic hashing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BATCH3_MODELS } from '../gmc-batch3-config.js';
import { BATCH1_MODELS } from '../gmc-batch1-config.js';
import { BATCH2_MODELS } from '../gmc-batch2-config.js';
import { identityDrift, isVariantAxis, variantKey } from '../gmc-identity.js';
import { classifyChipset } from '../gmc-chipset.js';
import { classifyChargingWattage } from '../gmc-normalize.js';
import { mergeField } from '../gmc-merge.js';
import { buildEvidenceRow, requireEvidence } from '../gmc-evidence.js';
import { classifyPageRole } from '../gmc-seed-resolve.js';
import { mapPairsToSpecs } from '../gmc-extract.js';
import { bindUnitFromLabel } from '../gmc-approval.js';
import { classifyCameraField } from '../gmc-camera.js';
import { classifyBatteryCapacity } from '../gmc-battery.js';
import { detectA15Contamination } from '../gmc-a15-guard.js';

const A35EXP = { region: 'Levant', baseModelCode: 'SM-A356E', productSku: 'SM-A356EZYVMEA', supportSku: 'SM-A356EZYVMEA' };

test('01 only the locked Batch 3 seeds are used (official samsung.com)', () => {
  assert.equal(BATCH3_MODELS.length, 2);
  for (const m of BATCH3_MODELS) for (const u of [...m.productUrls, ...m.supportUrls]) assert.match(u, /^https:\/\/www\.samsung\.com\//);
});
test('02 Batch 1 config unchanged', () => assert.deepEqual(BATCH1_MODELS.map((m) => m.modelCodeHint), ['SM-A566B', 'SM-A366B', 'SM-A166E']));
test('03 Batch 2 config unchanged', () => assert.deepEqual(BATCH2_MODELS.map((m) => m.verifiedBaseModelCode), ['SM-A266B', 'SM-A066E']));
test('04 A35 identity (SM-A356E, Levant)', () => { const m = BATCH3_MODELS[0]; assert.equal(m.verifiedBaseModelCode, 'SM-A356E'); assert.equal(m.region, 'Levant'); });
test('05 A25 identity (SM-A256E, Levant)', () => { const m = BATCH3_MODELS[1]; assert.equal(m.verifiedBaseModelCode, 'SM-A256E'); assert.equal(m.region, 'Levant'); });
test('06 no A15 anywhere in the Batch 3 config', () => { for (const m of BATCH3_MODELS) assert.ok(!detectA15Contamination(JSON.stringify(m)).contaminated); });
test('07 an A15 URL is contamination (would be blocked/never fetched)', () => assert.ok(detectA15Contamination('https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a15-5g-sm-a156e/').contaminated));
test('08 an A35 identity is NOT flagged as A15', () => assert.ok(!detectA15Contamination('galaxy-a35-5g SM-A356EZYVMEA').contaminated));
test('09 A35 identity drift detected (wrong family)', () => assert.ok(identityDrift(A35EXP, { commercialName: 'x', baseModelCode: 'SM-A155F', fullSku: 'SM-A155F', region: 'Levant' }).drift));
test('10 color/storage are not variant axes', () => { assert.equal(isVariantAxis('color'), false); assert.equal(isVariantAxis('storage_gb'), false); });
test('11 variant key excludes color/storage', () => assert.ok(!/lemon|256/i.test(variantKey({ baseModelCode: 'SM-A356E', region: 'Levant', simConfiguration: 'Dual', networkGeneration: '5G' }))));
test('12 product page role', () => assert.equal(classifyPageRole('https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a35-5g-awesome-lemon-256gb-sm-a356ezyvmea/'), 'product_page'));
test('13 support page role', () => assert.equal(classifyPageRole('https://www.samsung.com/levant/support/model/SM-A356EZYVMEA/'), 'support_page'));
test('14 rendered spec pairs parsed', () => assert.ok(mapPairsToSpecs([{ label: 'Storage (GB)', value: '256' }]).specs.some((s) => s.fieldKey === 'storage_gb')));
test('15 deterministic label/value binding', () => { assert.ok(bindUnitFromLabel('Battery Capacity (mAh, Typical)', '5000', 'mAh', ['mah']).bound); assert.ok(bindUnitFromLabel('Weight (g)', '209', 'g', ['g']).bound); });
test('16 ambiguous binding blocked (runtime "Up to 23")', () => assert.ok(!bindUnitFromLabel('Battery', 'Up to 23', 'mAh', ['mah']).bound));
test('17 battery typical fills battery_mah', () => assert.equal(classifyBatteryCapacity('Battery Capacity (mAh, Typical)', '5000').fieldKey, 'battery_mah'));
test('18 rated battery separated (not battery_mah)', () => { const r = classifyBatteryCapacity('Rated Capacity (mAh)', '4905'); assert.equal(r.fieldKey, 'battery_capacity_rated_mah'); assert.equal(r.productionEligible, false); });
test('19 connector normalized', () => assert.equal(mapPairsToSpecs([{ label: 'USB Interface', value: 'USB Type-C' }]).specs.find((s) => s.fieldKey === 'connector_type')!.normalizedValue, 'usb_c'));
test('20 USB standard extracted', () => assert.ok(mapPairsToSpecs([{ label: 'USB version', value: 'USB 2.0' }]).specs.some((s) => s.fieldKey === 'usb_standard')));
test('21 charger wattage not a device fact', () => assert.equal(classifyChargingWattage('25W', { mentionsCharger: true }).productionEligible, false));
test('22 device wattage review-only; never min_wattage', () => { assert.equal(classifyChargingWattage('45W', { mentionsDevice: true }).semanticGroup, 'device_maximum_charging_wattage'); for (const ctx of [{}, { mentionsCharger: true }]) assert.notEqual(classifyChargingWattage('25W', ctx).semanticGroup, 'min_wattage'); });
test('23 CPU frequency is not a chipset', () => assert.equal(classifyChipset({ label: 'CPU Speed', value: '2.4GHz, 2GHz' }).state, 'cpu_frequency_only'));
test('24 multi-lens camera array not auto-split', () => { const c = classifyCameraField('Rear Camera (multiple)', '50.0 MP + 8.0 MP + 5.0 MP'); assert.equal(c.classification, 'ambiguous_camera_array'); assert.equal(c.fieldKey, null); });
test('25 every spec requires evidence', () => { assert.ok(!requireEvidence({ sourceUrl: '', evidenceQuote: 'x', rawValue: '5000' })); assert.ok(requireEvidence({ sourceUrl: 'u', evidenceQuote: 'q', rawValue: '5000' })); });
test('26 official conflict preserved', () => assert.equal(mergeField([{ normalizedValue: '5000', region: 'Levant', sku: 'A', pageRole: 'p', identityMatch: true }, { normalizedValue: '4905', region: 'Levant', sku: 'A', pageRole: 'p', identityMatch: true }]).state, 'official_conflict'));
test('27 missing stays missing', () => assert.equal(mapPairsToSpecs([{ label: 'Marketing', value: 'x' }]).specs.length, 0));
test('28 evidence hashing deterministic + research-only', () => {
  const inp = { deviceId: 'd', variantId: 'v', fieldKey: 'weight_g', rawLabel: 'Weight (g)', rawValue: '209', normalizedValue: '209', unit: 'g', sourceUrl: 'u', pageRole: 'product_page', sectionLabel: 'specifications', evidenceQuote: 'Weight (g): 209', domLocation: 'rendered_spec_table', sourceRegion: 'Levant', identityMatch: true, unitMatch: true, semanticMatch: true, sourceContentHash: 'h', confidenceState: 'x' };
  assert.equal(buildEvidenceRow(inp).evidenceHash, buildEvidenceRow(inp).evidenceHash); assert.equal(buildEvidenceRow(inp).productionDbApproved, false);
});
