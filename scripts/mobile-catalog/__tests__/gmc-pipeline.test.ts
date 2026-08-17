// GMC-1 pipeline acceptance tests (PHASE T, adapted): the collection PIPELINE handles the required cases
// deterministically and OFFLINE — normalization, charging semantics, device identity, duplicate/variant
// classification, validators, the bounded robots-respecting collector, and the example fixtures — while inventing
// nothing and touching no Dev DB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeConnector, normalizeBatteryMah, normalizeWeightGrams, normalizeDisplayInches, normalizeBoolean, normalizeWatts, classifyChargingWattage } from '../gmc-normalize.js';
import { deviceId, classifyDuplicate, validateDataset } from '../gmc-validate.js';
import { robotsAllows, probeSource, sourceTierForHost } from '../gmc-collect.js';
import { DATASETS } from '../gmc-schema.js';

const ROOT = (() => { let d = dirname(fileURLToPath(import.meta.url)); for (let i = 0; i < 12; i++) { try { readFileSync(resolve(d, 'package.json')); return d; } catch { d = dirname(d); } } throw new Error('root'); })();

// ── normalization ──
test('1. connector normalization is closed (usb_c / lightning / micro_usb); unknown stays null', () => {
  for (const s of ['USB Type-C', 'usb type c', 'Type-C', 'USB-C']) assert.equal(normalizeConnector(s).normalizedValue, 'usb_c');
  assert.equal(normalizeConnector('Apple Lightning').normalizedValue, 'lightning');
  assert.equal(normalizeConnector('proprietary').normalizedValue, null);
});
test('2. battery/weight/display require an EXPLICIT unit; a bare number keeps unit null', () => {
  assert.deepEqual([normalizeBatteryMah('5,000 mAh').normalizedValue, normalizeBatteryMah('5,000 mAh').unit], ['5000', 'mAh']);
  assert.equal(normalizeBatteryMah('5000').unit, null);   // no explicit unit -> never assumed
  assert.deepEqual([normalizeWeightGrams('202 g').normalizedValue, normalizeWeightGrams('202 g').unit], ['202', 'g']);
  assert.deepEqual([normalizeDisplayInches('6.67 inches').normalizedValue, normalizeDisplayInches('6.67 inches').unit], ['6.67', 'inch']);
});
test('3. unknown/unspecified booleans are NEVER coerced to false', () => {
  assert.equal(normalizeBoolean('yes').normalizedValue, 'true'); assert.equal(normalizeBoolean('no').normalizedValue, 'false');
  assert.equal(normalizeBoolean('unspecified').normalizedValue, null); assert.equal(normalizeBoolean('').note, 'unknown_not_coerced_to_false');
});
test('4. a negative/erroneous number is preserved (not corrected); no Math.abs', () => {
  assert.equal(normalizeWatts('-20 W').normalizedValue, '-20');   // preserved for downstream review, never fixed
});

// ── charging semantics (PHASE N) ──
test('5. a bare "Fast charging 25W" is AMBIGUOUS and not production-eligible; never min_wattage', () => {
  const c = classifyChargingWattage('Fast charging 25W', {});
  assert.equal(c.semanticGroup, 'ambiguous'); assert.equal(c.productionEligible, false); assert.equal(c.reviewRequired, true);
});
test('6. a device-qualified wattage maps to device_maximum_charging_wattage; a charger-qualified one is not a device fact', () => {
  assert.equal(classifyChargingWattage('25W', { mentionsDevice: true }).semanticGroup, 'device_maximum_charging_wattage');
  assert.equal(classifyChargingWattage('25W', { mentionsCharger: true }).productionEligible, false);
  assert.equal(classifyChargingWattage('15W', { mentionsWireless: true }).semanticGroup, 'wireless_charging_wattage');
});

// ── identity + duplicates ──
test('7. device identity is deterministic and never the display name alone', () => {
  const a = deviceId({ brand: 'Samsung', canonicalModel: 'Galaxy A55', modelCode: 'SM-A556E', region: 'global' });
  const b = deviceId({ brand: 'Samsung', canonicalModel: 'Galaxy A55', modelCode: 'SM-A556B', region: 'eu' });
  assert.notEqual(a, b); assert.equal(a, deviceId({ brand: 'Samsung', canonicalModel: 'Galaxy A55', modelCode: 'SM-A556E', region: 'global' }));
});
test('8. duplicate classification separates regional / hardware / network / storage variants; no auto-merge on doubt', () => {
  assert.equal(classifyDuplicate({ modelCode: 'SM-A556E' }, { modelCode: 'SM-A556E' }), 'exact_duplicate');
  assert.equal(classifyDuplicate({ normalizedName: 'galaxy a55', region: 'global' }, { normalizedName: 'galaxy a55', region: 'eu' }), 'regional_alias');
  assert.equal(classifyDuplicate({ normalizedName: 'x', chipset: 'sd7' }, { normalizedName: 'x', chipset: 'exynos' }), 'hardware_variant');
  assert.equal(classifyDuplicate({ normalizedName: 'x' }, { normalizedName: 'y' }), 'separate_device');
});

// ── validators ──
test('9. validator: header match, unknown field key, invalid tier, banned min_wattage, non-positive battery', () => {
  const cols = [...DATASETS.mobile_device_specs];
  const good = validateDataset('mobile_device_specs', cols, [cols.map((c) => (c === 'field_key' ? 'battery_mah' : c === 'source_tier' ? 'T0' : c === 'normalized_value' ? '5000' : 'x'))]);
  assert.equal(good.ok, true);
  const bad = validateDataset('mobile_device_specs', cols, [cols.map((c) => (c === 'field_key' ? 'min_wattage' : c === 'source_tier' ? 'T9' : c === 'normalized_value' ? '5000' : 'x'))]);
  assert.ok(bad.issues.some((i) => i.code === 'banned_min_wattage') && bad.issues.some((i) => i.code === 'invalid_tier'));
  const neg = validateDataset('mobile_device_specs', cols, [cols.map((c) => (c === 'field_key' ? 'battery_mah' : c === 'source_tier' ? 'T0' : c === 'normalized_value' ? '-5' : 'x'))]);
  assert.ok(neg.issues.some((i) => i.code === 'non_positive_battery'));
});
test('10. the example fixtures conform to their schema headers', () => {
  for (const name of ['mobile_devices', 'mobile_device_specs'] as const) {
    const txt = readFileSync(resolve(ROOT, `scripts/mobile-catalog/schema/${name}.example.csv`), 'utf8').trim().split('\n');
    const header = txt[0].split(',');
    assert.deepEqual(header, [...DATASETS[name]], `${name} example header matches schema`);
  }
});

// ── collector (offline, injected fetch) ──
test('11. robots: a disallow wins; an allowed path passes', () => {
  const robots = 'User-agent: *\nDisallow: /forum/\nDisallow: /a/';
  assert.equal(robotsAllows(robots, '/samsung_galaxy_a55.php'), true);
  assert.equal(robotsAllows(robots, '/forum/x'), false);
});
test('12. probeSource records metadata only (hash + status + spec-presence), never extracts a spec', async () => {
  const fakeFetch = (async () => ({ ok: true, status: 200, url: 'https://www.samsung.com/x', text: async () => '<html>Galaxy A55 page (JS app shell, no static specs)</html>' })) as unknown as typeof fetch;
  const p = await probeSource('https://www.samsung.com/x', { fetchImpl: fakeFetch, nowIso: () => '2026-07-20T00:00:00.000Z' });
  assert.equal(p.ok, true); assert.equal(p.staticSpecTextPresent, false); assert.ok(p.contentHash && p.contentHash.length === 64);
  assert.ok((p.warnings).includes('spec_text_not_in_static_html_requires_governed_rendered_extraction'));
});
test('13. probeSource honours robots disallow without fetching', async () => {
  let fetched = false; const fakeFetch = (async () => { fetched = true; return { ok: true, status: 200, url: '', text: async () => '' }; }) as unknown as typeof fetch;
  const p = await probeSource('https://x.com/blocked', { fetchImpl: fakeFetch, nowIso: () => 'z', robotsTxt: 'User-agent: *\nDisallow: /blocked' });
  assert.equal(p.reason, 'robots_disallow'); assert.equal(fetched, false);
});
test('14. source tier is derived from host and a retailer/marketplace is never auto-promoted above T2', () => {
  assert.equal(sourceTierForHost('www.samsung.com').tier, 'T0');
  assert.equal(sourceTierForHost('www.gsmarena.com').tier, 'T1');
  assert.equal(sourceTierForHost('www.amazon.eg').tier, 'T2');
  assert.equal(sourceTierForHost('some-reseller.example').tier, 'T2');
});
test('15. no invented data: an empty raw value yields a null normalized value, not a guess', () => {
  assert.equal(normalizeBatteryMah('').normalizedValue, null); assert.equal(normalizeConnector('').normalizedValue, null);
});
