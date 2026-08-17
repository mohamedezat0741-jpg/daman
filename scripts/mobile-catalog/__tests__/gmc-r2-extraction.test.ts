// GMC-2A-R2 — offline tests for the live-extraction governance (no network/browser/Dev DB). Covers locked-seeds-only,
// identity drift, base-code/SKU preservation, color/storage-not-a-device, page roles, structured + rendered parsing,
// label/value binding (English + Arabic), ambiguous-binding rejection, battery/connector normalization, charging +
// chipset governance, conflict/missing preservation, evidence requirement, and deterministic (resumable) hashing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BATCH1_MODELS } from '../gmc-batch1-config.js';
import { identityDrift, isVariantAxis, variantKey } from '../gmc-identity.js';
import { classifyChipset } from '../gmc-chipset.js';
import { mergeField } from '../gmc-merge.js';
import { buildEvidenceRow, requireEvidence } from '../gmc-evidence.js';
import { classifyPageRole } from '../gmc-seed-resolve.js';
import { parseJsonLd, mapPairsToSpecs, displayInchesFromCombined } from '../gmc-extract.js';
import { classifyChargingWattage } from '../gmc-normalize.js';
import { bindUnitFromLabel } from '../gmc-approval.js';

const EXP = { region: 'Egypt', baseModelCode: 'SM-A566B', productSku: 'SM-A566BZKWMEA', supportSku: 'SM-A566BZKVMEA' };

test('01 locked seeds only: every configured seed is an official samsung.com URL', () => {
  for (const m of BATCH1_MODELS) { assert.ok(m.exactProductUrls.length >= 1); for (const u of m.exactProductUrls) assert.match(u, /^https:\/\/www\.samsung\.com\//); }
});
test('02 arbitrary/off-host URL is not an accepted page role source', () => {
  assert.equal(classifyPageRole('https://gsmarena.com/galaxy-a56'), 'unknown');   // not samsung -> never product/support
});
test('03 identity drift is detected and blocks', () => {
  assert.ok(!identityDrift(EXP, { commercialName: 'Galaxy A56 5G', baseModelCode: 'SM-A566B', fullSku: 'SM-A566BZKWMEA', region: 'Egypt' }).drift);
  assert.ok(identityDrift(EXP, { commercialName: 'x', baseModelCode: 'SM-A555X', fullSku: 'SM-A555XZZZ', region: 'Egypt' }).drift);
});
test('04 A56 base code preserved', () => assert.equal(BATCH1_MODELS.find((m) => m.key === 'galaxy-a56-5g')!.modelCodeHint, 'SM-A566B'));
test('05 A36 base code preserved', () => assert.equal(BATCH1_MODELS.find((m) => m.key === 'galaxy-a36-5g')!.modelCodeHint, 'SM-A366B'));
test('06 A16 SM-A166E preserved (regional 5G base, not global SM-A166B)', () => assert.equal(BATCH1_MODELS.find((m) => m.key === 'galaxy-a16-5g')!.modelCodeHint, 'SM-A166E'));
test('07 full SKU accepted only if it is one of the locked SKUs', () => {
  assert.ok(!identityDrift(EXP, { commercialName: 'x', baseModelCode: 'SM-A566B', fullSku: 'SM-A566BZKVMEA', region: 'Egypt' }).drift);   // support SKU ok
  assert.ok(identityDrift(EXP, { commercialName: 'x', baseModelCode: 'SM-A566B', fullSku: 'SM-A566BZZZZZZ', region: 'Egypt' }).drift);
});
test('08 color is NOT a separate-device axis', () => assert.equal(isVariantAxis('color'), false));
test('09 storage is NOT a separate-device axis', () => assert.equal(isVariantAxis('storage_gb'), false));
test('10 regional/SIM/network ARE variant axes; variant key excludes color/storage', () => {
  assert.ok(isVariantAxis('regional_sku') && isVariantAxis('sim_configuration') && isVariantAxis('network_generation'));
  const k = variantKey({ baseModelCode: 'SM-A566B', region: 'Egypt', simConfiguration: 'Dual', networkGeneration: '5G' });
  assert.ok(k.includes('SM-A566B') && k.includes('EGYPT') && !/graphite|256/i.test(k));
});
test('11 product page role detected', () => assert.equal(classifyPageRole('https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a56-5g-graphite-256gb-sm-a566bzkwmea/'), 'product_page'));
test('12 support page role detected', () => assert.equal(classifyPageRole('https://www.samsung.com/eg/support/model/SM-A566BZKVMEA/'), 'support_page'));
test('13 structured JSON-LD Product is parsed', () => {
  const j = parseJsonLd('<script type="application/ld+json">{"@type":"Product","name":"Galaxy A56 5G","sku":"SM-A566BZKWMEA"}</script>');
  assert.equal(j[0].name, 'Galaxy A56 5G');
});
test('14 rendered spec pairs are parsed to governed fields', () => {
  const { specs } = mapPairsToSpecs([{ label: 'Storage (GB)', value: '256' }, { label: 'Bluetooth version', value: 'Bluetooth v5.3' }]);
  assert.ok(specs.find((s) => s.fieldKey === 'storage_gb')); assert.ok(specs.find((s) => s.fieldKey === 'bluetooth_version'));
});
test('15 field label/value binding (English + Arabic unit token)', () => {
  assert.ok(bindUnitFromLabel('Weight (g)', '198', 'g', ['g', 'جم']).bound);
  assert.ok(bindUnitFromLabel('الوزن (جم)', '198', 'g', ['g', 'جم']).bound);
  assert.ok(bindUnitFromLabel('قدرة البطارية (مللي أمبير/ساعة، نموذجية)', '5000', 'mAh', ['mah', 'مللي أمبير']).bound);
});
test('16 ambiguous binding rejected (runtime "Up to 15" is not a mAh capacity)', () => {
  assert.ok(!bindUnitFromLabel('Battery', 'Up to 15', 'mAh', ['mah', 'مللي أمبير']).bound);
});
test('17 battery normalized only when mAh is stated', () => {
  const { specs } = mapPairsToSpecs([{ label: 'قدرة البطارية (مللي أمبير/ساعة، نموذجية)', value: '5000' }]);
  const b = specs.find((s) => s.fieldKey === 'battery_mah'); assert.ok(b); assert.ok(b!.reviewRequired);   // unit lives in label -> review
});
test('18 connector normalized (USB Type-C -> usb_c)', () => {
  const { specs } = mapPairsToSpecs([{ label: 'الاتصال', value: 'USB Type-C' }]);
  assert.equal(specs.find((s) => s.fieldKey === 'connector_type')!.normalizedValue, 'usb_c');
});
test('19 adapter/charger wattage is rejected as a device fact', () => {
  const c = classifyChargingWattage('25W', { mentionsCharger: true });
  assert.equal(c.semanticGroup, 'charger_output_wattage'); assert.equal(c.productionEligible, false); assert.ok(c.reviewRequired);
});
test('20 device-qualified wattage maps to the device charging group (approval still gated downstream)', () => {
  const c = classifyChargingWattage('45W', { mentionsDevice: true });
  assert.equal(c.semanticGroup, 'device_maximum_charging_wattage'); assert.equal(c.watts, '45');
  // an unqualified wattage is never a device fact (no min_wattage, never auto-attributed)
  assert.equal(classifyChargingWattage('25W', {}).semanticGroup, 'ambiguous');
});
test('21 CPU frequency is NOT a chipset', () => {
  assert.equal(classifyChipset({ label: 'CPU Speed', value: '2.9GHz, 2.6GHz, 1.9GHz' }).state, 'cpu_frequency_only');
  assert.equal(classifyChipset({ label: 'Chipset', value: 'Exynos 1580' }).state, 'labeled_official_specification');
});
test('22 every evidence row requires a source + quote', () => {
  assert.ok(!requireEvidence({ sourceUrl: '', evidenceQuote: 'x', rawValue: '5000' }));
  assert.ok(!requireEvidence({ sourceUrl: 'u', evidenceQuote: '', rawValue: '5000' }));
  assert.ok(requireEvidence({ sourceUrl: 'u', evidenceQuote: 'q', rawValue: '5000' }));
});
test('23 same-identity conflict is preserved (never last-write-wins)', () => {
  const m = mergeField([{ normalizedValue: '5000', region: 'Egypt', sku: 'SM-A566BZKWMEA', pageRole: 'product_page', identityMatch: true }, { normalizedValue: '4900', region: 'Egypt', sku: 'SM-A566BZKWMEA', pageRole: 'specifications_page', identityMatch: true }]);
  assert.equal(m.state, 'official_conflict'); assert.ok(m.conflict);
});
test('24 region/SKU differences are not conflicts; agreement collapses', () => {
  // same SKU across regions -> regional_difference
  assert.equal(mergeField([{ normalizedValue: '198', region: 'Egypt', sku: 'A', pageRole: 'p', identityMatch: true }, { normalizedValue: '200', region: 'Levant', sku: 'A', pageRole: 'p', identityMatch: true }]).state, 'regional_difference');
  // different SKU -> sku_specific_difference (not a conflict)
  assert.equal(mergeField([{ normalizedValue: '198', region: 'Egypt', sku: 'A', pageRole: 'p', identityMatch: true }, { normalizedValue: '200', region: 'Egypt', sku: 'B', pageRole: 'p', identityMatch: true }]).state, 'sku_specific_difference');
  assert.equal(mergeField([{ normalizedValue: '5000', region: 'Egypt', sku: 'A', pageRole: 'p', identityMatch: true }, { normalizedValue: '5000', region: 'Egypt', sku: 'A', pageRole: 'p', identityMatch: true }]).state, 'exact_official_agreement');
});
test('25 missing stays missing (unmapped label is never guessed into a field)', () => {
  const { specs, unmappedLabels } = mapPairsToSpecs([{ label: 'Some Marketing Row', value: 'lorem' }]);
  assert.equal(specs.length, 0); assert.ok(unmappedLabels.includes('Some Marketing Row'));
});
test('26 dimension is assigned by magnitude (reversed Arabic order not misattributed)', () => {
  const { specs } = mapPairsToSpecs([{ label: 'الأبعاد (ارتفاع × عرض × عمق، مم)', value: '7.4 x 77.5 x 162.2' }]);
  assert.equal(specs.find((s) => s.fieldKey === 'height_mm')!.normalizedValue, '162.2');
  assert.equal(specs.find((s) => s.fieldKey === 'thickness_mm')!.normalizedValue, '7.4');
});
test('27 display inch isolated from a combined mm/inch value (both orders)', () => {
  assert.equal(displayInchesFromCombined('169.1mm (6.7")').normalizedValue, '6.7');
  assert.equal(displayInchesFromCombined('170.1 مم ("6.7)').normalizedValue, '6.7');
});
test('28 evidence hashing is deterministic (checkpoint resume returns same ids)', () => {
  const inp = { deviceId: 'd', variantId: 'v', fieldKey: 'weight_g', rawLabel: 'الوزن (جم)', rawValue: '198', normalizedValue: '198', unit: 'g', sourceUrl: 'u', pageRole: 'product_page', sectionLabel: 'specifications', evidenceQuote: 'الوزن (جم): 198', domLocation: 'rendered_spec_table', sourceRegion: 'Egypt', identityMatch: true, unitMatch: true, semanticMatch: true, sourceContentHash: 'h', confidenceState: 'x' };
  assert.equal(buildEvidenceRow(inp).evidenceHash, buildEvidenceRow(inp).evidenceHash);
  assert.equal(buildEvidenceRow(inp).productionDbApproved, false);
});
test('29 chipset marketing name (unlabeled) is a review candidate, not accepted', () => {
  assert.equal(classifyChipset({ marketingText: 'Powered by Exynos 1580 for great performance' }).state, 'official_marketing_candidate');
});
test('30 two disagreeing labeled chipsets are a preserved conflict', () => {
  assert.equal(classifyChipset({ label: 'Chipset', value: 'Exynos 1580', labeledValues: ['Exynos 1580', 'Snapdragon'] }).state, 'conflict');
});
