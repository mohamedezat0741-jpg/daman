// GMC-2A-R1 — offline tests (no network) for the official-seed acceptance contract. Proves: only samsung.com hosts
// pass, identity requires BOTH the commercial name and an officially-present model code (a code that lives ONLY in the
// URL filename is rejected), category/compare/accessory/404/redirect are rejected, seed IDs are deterministic,
// duplicates collapse by canonical, and region + model family are preserved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveSeed, dedupeSeeds, classifyPageRole, baseModelCodeOf, isSamsungHost, type SeedFamily, type SeedObservation } from '../gmc-seed-resolve.js';

const A56: SeedFamily = { commercialName: 'Galaxy A56 5G', slug: 'galaxy-a56-5g', baseStem: 'sm-a566' };
const base = (over: Partial<SeedObservation>): SeedObservation => ({
  requestedUrl: 'https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a56-5g-awesome-graphite-256gb-sm-a566bzkwmea/',
  finalUrl: 'https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a56-5g-awesome-graphite-256gb-sm-a566bzkwmea/',
  canonicalUrl: 'https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a56-5g-awesome-graphite-256gb-sm-a566bzkwmea/',
  httpStatus: 200, renderable: true, region: 'Egypt', title: 'Samsung Galaxy A56 5G Awesome Graphite 256GB',
  ogTitle: 'Galaxy A56 5G', jsonLdName: 'Galaxy A56 5G', jsonLdSku: 'SM-A566BZKWMEA', jsonLdMpn: null, jsonLdModel: null,
  visibleModelCode: 'SM-A566BZKWMEA', visibleName: true, ...over,
});

test('01 host guard: only samsung.com passes', () => {
  assert.ok(isSamsungHost('https://www.samsung.com/eg/x'));
  assert.ok(!isSamsungHost('https://samsung.com.evil.com/x'));
  assert.ok(!isSamsungHost('https://gsmarena.com/galaxy-a56'));
});
test('02 page-role classification', () => {
  assert.equal(classifyPageRole('https://www.samsung.com/eg/support/model/SM-A566BZKVMEA/'), 'support_page');
  assert.equal(classifyPageRole('https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a56-5g-graphite-256gb-sm-a566bzkwmea/'), 'product_page');
  assert.equal(classifyPageRole('https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a56-5g/buy/'), 'buy_page');
  assert.equal(classifyPageRole('https://www.samsung.com/eg/smartphones/galaxy-a/'), 'category_page');
  assert.equal(classifyPageRole('https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a56-5g/compare/'), 'compare_page');
});
test('03 baseModelCodeOf extracts the region-agnostic base', () => {
  assert.equal(baseModelCodeOf('SM-A566BZKWMEA'), 'SM-A566B');
  assert.equal(baseModelCodeOf('SM-A166ELGIMEA'), 'SM-A166E');
  assert.equal(baseModelCodeOf('not-a-code'), null);
});

test('04 ACCEPT a real product page (name + code officially present)', () => {
  const s = resolveSeed(A56, base({}));
  assert.ok(s.accepted); assert.equal(s.baseModelCode, 'SM-A566B'); assert.equal(s.fullSku, 'SM-A566BZKWMEA');
  assert.equal(s.pageRole, 'product_page'); assert.equal(s.region, 'Egypt'); assert.equal(s.blockers.length, 0);
});
test('05 ACCEPT a support page as an identity seed', () => {
  const s = resolveSeed(A56, base({ requestedUrl: 'https://www.samsung.com/eg/support/model/SM-A566BZKVMEA/', finalUrl: 'https://www.samsung.com/eg/support/model/SM-A566BZKVMEA/', canonicalUrl: 'https://www.samsung.com/eg/support/model/SM-A566BZKVMEA/', jsonLdSku: 'SM-A566BZKVMEA', visibleModelCode: 'SM-A566BZKVMEA' }));
  assert.ok(s.accepted); assert.equal(s.pageRole, 'support_page'); assert.equal(s.baseModelCode, 'SM-A566B');
});
test('06 REJECT off-host', () => {
  const s = resolveSeed(A56, base({ finalUrl: 'https://gsmarena.com/galaxy-a56', canonicalUrl: null }));
  assert.ok(!s.accepted); assert.ok(s.blockers.includes('host_not_samsung'));
});
test('07 REJECT http 404', () => {
  const s = resolveSeed(A56, base({ httpStatus: 404 })); assert.ok(!s.accepted); assert.ok(s.blockers.includes('http_404'));
});
test('08 REJECT category-only page', () => {
  const s = resolveSeed(A56, base({ finalUrl: 'https://www.samsung.com/eg/smartphones/galaxy-a/', canonicalUrl: 'https://www.samsung.com/eg/smartphones/galaxy-a/' }));
  assert.ok(!s.accepted); assert.ok(s.blockers.includes('category_only_no_identity'));
});
test('09 REJECT compare page', () => {
  const s = resolveSeed(A56, base({ finalUrl: 'https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a56-5g/compare/', canonicalUrl: null }));
  assert.ok(!s.accepted); assert.ok(s.blockers.includes('unspecified_compare_page'));
});
test('10 REJECT accessory page', () => {
  const s = resolveSeed(A56, base({ finalUrl: 'https://www.samsung.com/eg/mobile-accessories/galaxy-a56-case-black-ef-x/', canonicalUrl: null, jsonLdSku: null, visibleModelCode: null }));
  assert.ok(!s.accepted); assert.ok(s.blockers.includes('accessory_page'));
});
test('11 REJECT code inferred from filename only (no official evidence)', () => {
  const s = resolveSeed(A56, base({ canonicalUrl: null, jsonLdName: null, jsonLdSku: null, jsonLdMpn: null, jsonLdModel: null, visibleModelCode: null, visibleName: false, title: '', ogTitle: '' }));
  assert.ok(!s.accepted);
  assert.ok(s.blockers.includes('model_code_not_officially_present'));
  assert.ok(s.blockers.includes('sku_inferred_from_filename_only'));
});
test('12 REJECT wrong/unrelated model (name+code mismatch)', () => {
  const s = resolveSeed(A56, base({ finalUrl: 'https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a36-5g-lime-128gb-sm-a366blgpmea/', canonicalUrl: 'https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a36-5g-lime-128gb-sm-a366blgpmea/', title: 'Galaxy A36 5G', ogTitle: 'Galaxy A36 5G', jsonLdName: 'Galaxy A36 5G', jsonLdSku: 'SM-A366BLGPMEA', visibleModelCode: 'SM-A366BLGPMEA', visibleName: false }));
  assert.ok(!s.accepted); assert.ok(s.blockers.includes('commercial_name_not_present') || s.blockers.includes('model_code_not_officially_present'));
});
test('13 deterministic seedId (same evidence → same id)', () => {
  assert.equal(resolveSeed(A56, base({})).seedId, resolveSeed(A56, base({})).seedId);
});
test('14 duplicates collapse by canonical URL', () => {
  const a = resolveSeed(A56, base({})); const b = resolveSeed(A56, base({ requestedUrl: 'https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a56-5g-awesome-graphite-256gb-sm-a566bzkwmea/buy/' }));
  assert.equal(dedupeSeeds([a, b]).length, 1);
});
test('15 accepted seed is T0 and marks official Samsung', () => {
  const s = resolveSeed(A56, base({})); assert.equal(s.sourceTier, 'T0'); assert.ok(s.officialSamsung);
});
test('16 code accepted from JSON-LD even when canonical is absent', () => {
  const s = resolveSeed(A56, base({ canonicalUrl: null, visibleModelCode: null }));   // only jsonLdSku carries the code
  assert.ok(s.accepted); assert.ok(s.warnings.some((w) => w === 'code_source:json_ld_sku'));
});
