// GMC-2B-R1 — offline tests for the Batch 2 seed acceptance + 4G/5G separation. Proves only A26 5G + A06 5G are
// targeted, Batch 1 config is untouched, external/arbitrary/category/accessory/404 pages are rejected, identity comes
// from the official page (not filename), the 5G gate rejects 4G variants, seed IDs are deterministic, duplicates
// collapse, region/SKU are preserved, and the locked config holds only official samsung.com URLs + valid fingerprints.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BATCH2_MODELS, batch2IdentityFingerprint } from '../gmc-batch2-config.js';
import { BATCH1_MODELS } from '../gmc-batch1-config.js';
import { BATCH2_SEED_LIMITS, networkGenerationOf, resolveBatch2Seed, type Batch2Family } from '../gmc-batch2-seed.js';
import { classifyPageRole, dedupeSeeds } from '../gmc-seed-resolve.js';

const A26: Batch2Family = { commercialName: 'Galaxy A26 5G', slug: 'galaxy-a26-5g', fiveGStem: 'sm-a266', fourGStem: 'sm-a265' };
const A06: Batch2Family = { commercialName: 'Galaxy A06 5G', slug: 'galaxy-a06-5g', fiveGStem: 'sm-a066', fourGStem: 'sm-a065' };
// A26 Egypt page is ARABIC — brand word is "سامسونج", identity proven by canonical slug + visible code
const obs = (o: Record<string, unknown> = {}) => ({ requestedUrl: 'https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a26-5g-black-256gb-sm-a266bzkjmea/', finalUrl: 'https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a26-5g-black-256gb-sm-a266bzkjmea/', canonicalUrl: 'https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a26-5g-black-256gb-sm-a266bzkjmea/', httpStatus: 200, renderable: true, region: 'Egypt', deviceName: 'Galaxy A26 5G', title: 'سعر ومواصفات سامسونج A26 5G أسود 256GB', ogTitle: 'Galaxy A26 5G', jsonLdName: null, jsonLdSku: null, jsonLdMpn: null, jsonLdModel: null, visibleModelCode: 'SM-A266BZKJMEA', visibleName: true, ...o });

test('01 only A26 5G and A06 5G are targeted', () => {
  assert.equal(BATCH2_MODELS.length, 2);
  assert.deepEqual(BATCH2_MODELS.map((m) => m.commercialName), ['Galaxy A26 5G', 'Galaxy A06 5G']);
  for (const m of BATCH2_MODELS) assert.equal(m.expectedNetworkGeneration, '5G');
});
test('02 Batch 1 config is unchanged (still three A5x/A3x/A1x models)', () => {
  assert.equal(BATCH1_MODELS.length, 3);
  assert.deepEqual(BATCH1_MODELS.map((m) => m.modelCodeHint), ['SM-A566B', 'SM-A366B', 'SM-A166E']);
});
test('03 external host rejected', () => {
  const s = resolveBatch2Seed(A26, obs({ finalUrl: 'https://gsmarena.com/galaxy-a26-5g', canonicalUrl: null }));
  assert.ok(!s.accepted); assert.ok(s.blockers.includes('host_not_samsung'));
});
test('04 arbitrary non-samsung URL has no acceptable page role', () => assert.equal(classifyPageRole('https://example.com/x'), 'unknown'));
test('05 product page role', () => assert.equal(resolveBatch2Seed(A26, obs()).pageRole, 'product_page'));
test('06 support page role', () => {
  const u = 'https://www.samsung.com/eg/support/model/SM-A266BZIJMEA/';
  assert.equal(resolveBatch2Seed(A26, obs({ requestedUrl: u, finalUrl: u, canonicalUrl: u, title: 'Galaxy A26 5G | دعم سامسونج EG', visibleModelCode: 'SM-A266BZIJMEA' })).pageRole, 'support_page');
});
test('07 category page is rejected as a final seed', () => {
  const u = 'https://www.samsung.com/eg/smartphones/galaxy-a/';
  const s = resolveBatch2Seed(A26, obs({ requestedUrl: u, finalUrl: u, canonicalUrl: u, visibleModelCode: null }));
  assert.ok(!s.accepted);
});
test('08 accessory page is rejected', () => {
  const u = 'https://www.samsung.com/eg/mobile-accessories/galaxy-a26-case-black-ef-x/';
  assert.ok(!resolveBatch2Seed(A26, obs({ requestedUrl: u, finalUrl: u, canonicalUrl: null, visibleModelCode: null })).accepted);
});
test('09 soft/hard 404 rejected', () => assert.ok(!resolveBatch2Seed(A26, obs({ httpStatus: 404 })).accepted));
test('10 exact commercial identity required (slug or name)', () => assert.ok(resolveBatch2Seed(A26, obs()).exactCommercialNameMatched));
test('11 A26 5G is distinct from a hypothetical A26 4G', () => {
  assert.equal(networkGenerationOf('Galaxy A26 5G', 'SM-A266B', A26), '5G');
  assert.equal(networkGenerationOf('Galaxy A26', 'SM-A265X', A26), '4G');
});
test('12 A06 5G (SM-A066) is distinct from A06 4G (SM-A065)', () => {
  assert.equal(networkGenerationOf('Galaxy A06 5G', 'SM-A066E', A06), '5G');
  assert.equal(networkGenerationOf('Galaxy A06', 'SM-A065F', A06), '4G');
});
test('13 a 4G variant is rejected with a 4g_variant blocker', () => {
  const u = 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a06-black-128gb-sm-a065fzkgmea/';
  const s = resolveBatch2Seed(A06, { ...obs(), requestedUrl: u, finalUrl: u, canonicalUrl: u, region: 'Levant', deviceName: 'Galaxy A06', title: 'Galaxy A06', ogTitle: 'Galaxy A06', visibleModelCode: 'SM-A065FZKGMEA' });
  assert.ok(!s.accepted); assert.equal(s.networkGeneration, '4G'); assert.ok(s.blockers.includes('4g_variant'));
});
test('14 base code must be officially present (canonical/visible), not filename-only', () => {
  const s = resolveBatch2Seed(A26, obs({ canonicalUrl: null, visibleModelCode: null, jsonLdSku: null }));
  assert.ok(!s.accepted);   // code only in the URL filename -> not accepted
});
test('15 filename-only SKU is rejected', () => {
  const s = resolveBatch2Seed(A26, obs({ canonicalUrl: null, visibleModelCode: null, jsonLdName: null, title: '', ogTitle: '' }));
  assert.ok(!s.accepted); assert.ok(s.blockers.includes('model_code_not_officially_present') || s.blockers.includes('sku_inferred_from_filename_only'));
});
test('16 full SKU preserved', () => assert.equal(resolveBatch2Seed(A26, obs()).fullSku, 'SM-A266BZKJMEA'));
test('17 region preserved', () => assert.equal(resolveBatch2Seed(A06, { ...obs(), region: 'Levant' }).region, 'Levant'));
test('18 deterministic seed ID', () => assert.equal(resolveBatch2Seed(A26, obs()).seedId, resolveBatch2Seed(A26, obs()).seedId));
test('19 duplicate URL collapsed', () => {
  const a = resolveBatch2Seed(A26, obs()); const b = resolveBatch2Seed(A26, obs({ requestedUrl: 'https://www.samsung.com/eg/smartphones/galaxy-a/galaxy-a26-5g-black-256gb-sm-a266bzkjmea/buy/' }));
  assert.equal(dedupeSeeds([a, b] as never).length, 1);
});
test('20 an accepted A26/A06 seed is 5G, official, T0', () => {
  const s = resolveBatch2Seed(A26, obs());
  assert.ok(s.accepted); assert.equal(s.networkGeneration, '5G'); assert.ok(s.officialSamsung); assert.equal(s.sourceTier, 'T0');
});
test('21 bounded budget (2 devices, load/depth/retry caps)', () => {
  assert.equal(BATCH2_SEED_LIMITS.maxDevices, 2); assert.ok(BATCH2_SEED_LIMITS.maxTotalPageLoads <= 18);
  assert.equal(BATCH2_SEED_LIMITS.maxDepth, 1); assert.equal(BATCH2_SEED_LIMITS.retry, 1); assert.equal(BATCH2_SEED_LIMITS.concurrency, 1);
});
test('22 locked config holds only official samsung.com URLs (none guessed/off-host)', () => {
  for (const m of BATCH2_MODELS) for (const u of [...m.productUrls, ...m.supportUrls]) assert.match(u, /^https:\/\/www\.samsung\.com\//);
});
test('23 identity lock fingerprint is deterministic + matches the stored value', () => {
  for (const m of BATCH2_MODELS) assert.equal(batch2IdentityFingerprint(m), m.identityLockFingerprint);
});
test('24 A26 base code (SM-A266B, Egypt) and A06 base code (SM-A066E, Levant) preserved', () => {
  const a26 = BATCH2_MODELS.find((m) => m.key === 'galaxy-a26-5g')!; const a06 = BATCH2_MODELS.find((m) => m.key === 'galaxy-a06-5g')!;
  assert.equal(a26.verifiedBaseModelCode, 'SM-A266B'); assert.equal(a26.region, 'Egypt');
  assert.equal(a06.verifiedBaseModelCode, 'SM-A066E'); assert.equal(a06.region, 'Levant');
});
test('25 an unresolved (rejected) candidate never becomes a seed', () => {
  assert.ok(!resolveBatch2Seed(A06, { ...obs(), visibleModelCode: 'SM-A065FZKGMEA', finalUrl: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a06-black-128gb-sm-a065fzkgmea/', canonicalUrl: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a06-black-128gb-sm-a065fzkgmea/' }).accepted);
});
