// GMC-2B-R2 — offline tests for Batch 2 live extraction governance (no network/browser/Dev DB). Covers locked-seed-
// only, Batch 1 untouched, A26/A06 identity, the A06 4G exclusion, 5G-only, variant rules, page roles, label/value
// binding, battery typical/rated separation, connector/USB, charging + chipset governance, multi-lens camera ambiguity,
// evidence requirement, conflict/missing preservation, and deterministic (resumable) hashing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BATCH2_MODELS } from '../gmc-batch2-config.js';
import { BATCH1_MODELS } from '../gmc-batch1-config.js';
import { identityDrift, isVariantAxis, variantKey } from '../gmc-identity.js';
import { classifyChipset } from '../gmc-chipset.js';
import { classifyChargingWattage } from '../gmc-normalize.js';
import { mergeField } from '../gmc-merge.js';
import { buildEvidenceRow, requireEvidence } from '../gmc-evidence.js';
import { classifyPageRole } from '../gmc-seed-resolve.js';
import { mapPairsToSpecs, parseJsonLd } from '../gmc-extract.js';
import { bindUnitFromLabel } from '../gmc-approval.js';
import { classifyCameraField, mpTokens } from '../gmc-camera.js';
import { classifyBatteryType, classifyBatteryCapacity } from '../gmc-battery.js';

const A26EXP = { region: 'Egypt', baseModelCode: 'SM-A266B', productSku: 'SM-A266BZKJMEA', supportSku: 'SM-A266BZIJMEA' };
const A06EXP = { region: 'Levant', baseModelCode: 'SM-A066E', productSku: 'SM-A066ELGVMEA', supportSku: 'SM-A066EZAVMEA' };

test('01 only the locked Batch 2 seeds are used (official samsung.com)', () => {
  assert.equal(BATCH2_MODELS.length, 2);
  for (const m of BATCH2_MODELS) for (const u of [...m.productUrls, ...m.supportUrls]) assert.match(u, /^https:\/\/www\.samsung\.com\//);
});
test('02 Batch 1 config unchanged', () => assert.deepEqual(BATCH1_MODELS.map((m) => m.modelCodeHint), ['SM-A566B', 'SM-A366B', 'SM-A166E']));
test('03 A26 identity preserved (SM-A266B, Egypt)', () => { const m = BATCH2_MODELS.find((x) => x.key === 'galaxy-a26-5g')!; assert.equal(m.verifiedBaseModelCode, 'SM-A266B'); assert.equal(m.region, 'Egypt'); });
test('04 A06 identity preserved (SM-A066E, Levant)', () => { const m = BATCH2_MODELS.find((x) => x.key === 'galaxy-a06-5g')!; assert.equal(m.verifiedBaseModelCode, 'SM-A066E'); assert.equal(m.region, 'Levant'); });
test('05 A06 4G identity is a drift (rejected)', () => assert.ok(identityDrift(A06EXP, { commercialName: 'Galaxy A06', baseModelCode: 'SM-A065F', fullSku: 'SM-A065FZKGMEA', region: 'Levant' }).drift));
test('06 SM-A065F is not a locked Batch 2 SKU', () => { for (const m of BATCH2_MODELS) assert.ok(!m.productSku.includes('A065') && !m.supportSku.includes('A065')); });
test('07 A06 network generation is 5G (base SM-A066E)', () => assert.ok(BATCH2_MODELS.find((m) => m.key === 'galaxy-a06-5g')!.expectedNetworkGeneration === '5G'));
test('08 color is not a separate device', () => assert.equal(isVariantAxis('color'), false));
test('09 storage is not a separate device', () => assert.equal(isVariantAxis('storage_gb'), false));
test('10 regional SKU is a variant axis; the key excludes color/storage', () => {
  assert.ok(isVariantAxis('regional_sku'));
  assert.ok(!/black|256/i.test(variantKey({ baseModelCode: 'SM-A266B', region: 'Egypt', simConfiguration: 'Dual', networkGeneration: '5G' })));
});
test('11 product page role', () => assert.equal(classifyPageRole('https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a26-5g-black-256gb-sm-a266bzkjmea/'), 'product_page'));
test('12 support page role', () => assert.equal(classifyPageRole('https://www.samsung.com/eg/support/model/SM-A266BZIJMEA/'), 'support_page'));
test('13 structured metadata parsed', () => assert.equal(parseJsonLd('<script type="application/ld+json">{"@type":"Product","sku":"SM-A266BZKJMEA"}</script>')[0].sku, 'SM-A266BZKJMEA'));
test('14 rendered spec pairs parsed', () => assert.ok(mapPairsToSpecs([{ label: 'Storage (GB)', value: '256' }]).specs.some((s) => s.fieldKey === 'storage_gb')));
test('15 deterministic label/value binding (English + Arabic)', () => {
  assert.ok(bindUnitFromLabel('Battery Capacity (mAh, Typical)', '5000', 'mAh', ['mah', 'مللي أمبير']).bound);
  assert.ok(bindUnitFromLabel('الوزن (جم)', '200', 'g', ['g', 'جم']).bound);
});
test('16 ambiguous binding blocked', () => assert.ok(!bindUnitFromLabel('Battery', 'Up to 17', 'mAh', ['mah']).bound));
test('17 battery typical classification', () => {
  assert.equal(classifyBatteryType('Battery Capacity (mAh, Typical)'), 'typical');
  assert.equal(classifyBatteryCapacity('Battery Capacity (mAh, Typical)', '5000').fieldKey, 'battery_mah');
});
test('18 rated/minimum battery is a SEPARATE candidate (not battery_mah)', () => {
  assert.equal(classifyBatteryType('Rated Capacity (mAh)'), 'rated');
  const r = classifyBatteryCapacity('Rated Capacity (mAh)', '4900');
  assert.equal(r.fieldKey, 'battery_capacity_rated_mah'); assert.equal(r.productionEligible, false);
});
test('19 connector normalized', () => assert.equal(mapPairsToSpecs([{ label: 'الاتصال', value: 'USB Type-C' }]).specs.find((s) => s.fieldKey === 'connector_type')!.normalizedValue, 'usb_c'));
test('20 USB standard extracted', () => assert.ok(mapPairsToSpecs([{ label: 'USB version', value: 'USB 2.0' }]).specs.some((s) => s.fieldKey === 'usb_standard')));
test('21 charger wattage is not a device fact', () => assert.equal(classifyChargingWattage('25W', { mentionsCharger: true }).productionEligible, false));
test('22 device wattage is review-only (never min_wattage)', () => {
  assert.equal(classifyChargingWattage('45W', { mentionsDevice: true }).semanticGroup, 'device_maximum_charging_wattage');
  for (const ctx of [{}, { mentionsCharger: true }]) assert.notEqual(classifyChargingWattage('25W', ctx).semanticGroup, 'min_wattage');
});
test('23 CPU frequency is not a chipset', () => assert.equal(classifyChipset({ label: 'CPU Speed', value: '2.9GHz, 2.6GHz' }).state, 'cpu_frequency_only'));
test('24 a multi-lens camera array is NOT auto-split (ambiguous)', () => {
  const c = classifyCameraField('الكاميرا الخلفية - الدقة (متعددة)', '50.0 MP + 8.0 MP + 2.0 MP');
  assert.equal(c.classification, 'ambiguous_camera_array'); assert.equal(c.productionEligible, false); assert.equal(c.fieldKey, null);
  assert.deepEqual(mpTokens('50.0 MP + 8.0 MP + 2.0 MP'), ['50.0', '8.0', '2.0']);
});
test('25 a single labeled front lens maps to front_camera_mp', () => {
  const c = classifyCameraField('Front Camera - Resolution', '13 MP');
  assert.equal(c.fieldKey, 'front_camera_mp'); assert.equal(c.classification, 'labeled_single_lens'); assert.ok(c.productionEligible);
});
test('26 every spec requires evidence', () => { assert.ok(!requireEvidence({ sourceUrl: '', evidenceQuote: 'x', rawValue: '5000' })); assert.ok(requireEvidence({ sourceUrl: 'u', evidenceQuote: 'q', rawValue: '5000' })); });
test('27 official conflict preserved', () => assert.equal(mergeField([{ normalizedValue: '5000', region: 'Egypt', sku: 'A', pageRole: 'p', identityMatch: true }, { normalizedValue: '4900', region: 'Egypt', sku: 'A', pageRole: 'p', identityMatch: true }]).state, 'official_conflict'));
test('28 missing stays missing', () => assert.equal(mapPairsToSpecs([{ label: 'Marketing Row', value: 'x' }]).specs.length, 0));
test('29 evidence hashing is deterministic (checkpoint resume)', () => {
  const inp = { deviceId: 'd', variantId: 'v', fieldKey: 'weight_g', rawLabel: 'Weight (g)', rawValue: '200', normalizedValue: '200', unit: 'g', sourceUrl: 'u', pageRole: 'product_page', sectionLabel: 'specifications', evidenceQuote: 'Weight (g): 200', domLocation: 'rendered_spec_table', sourceRegion: 'Egypt', identityMatch: true, unitMatch: true, semanticMatch: true, sourceContentHash: 'h', confidenceState: 'x' };
  assert.equal(buildEvidenceRow(inp).evidenceHash, buildEvidenceRow(inp).evidenceHash);
  assert.equal(buildEvidenceRow(inp).productionDbApproved, false);
});
test('30 A26 base code / SKUs preserved', () => { const m = BATCH2_MODELS[0]; assert.equal(m.productSku, A26EXP.productSku); assert.equal(m.supportSku, A26EXP.supportSku); });
