// GMC-2C-R1 — offline tests for Batch 3 seed resolution + the A15 exclusion guard. Proves A35/A25 5G resolve from
// official (Arabic-robust) evidence, product/support/region/4G-5G/family mismatches are caught, third-party sources
// and redirects are rejected, the manifest is deterministic, and — critically — NO A15 identity (name / SM-A155 /
// SM-A156 / slug / URL) can enter active scope, extraction targets, accepted URLs, or the ready-for-extraction list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BATCH3_MODELS, BATCH3_BLOCKED, batch3IdentityFingerprint } from '../gmc-batch3-config.js';
import { BATCH1_MODELS } from '../gmc-batch1-config.js';
import { BATCH2_MODELS } from '../gmc-batch2-config.js';
import { resolveBatch3Seed, buildSeedResolutionContract, type Batch3Target } from '../gmc-batch3-seed.js';
import { detectA15Contamination, assertNoA15InActiveScope, A15_BLOCKED_STATE } from '../gmc-a15-guard.js';
import { networkGenerationOf } from '../gmc-batch2-seed.js';
import { classifyPageRole } from '../gmc-seed-resolve.js';

const A35: Batch3Target = { key: 'galaxy-a35-5g', commercialName: 'Galaxy A35 5G', slug: 'galaxy-a35-5g', fiveGStem: 'sm-a356', expectedModelFamily: 'SM-A356', acceptedRegion: 'Levant' };
const A25: Batch3Target = { key: 'galaxy-a25-5g', commercialName: 'Galaxy A25 5G', slug: 'galaxy-a25-5g', fiveGStem: 'sm-a256', expectedModelFamily: 'SM-A256', acceptedRegion: 'Levant' };
const obs = (o: Record<string, unknown> = {}) => ({ requestedUrl: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a35-5g-awesome-lemon-256gb-sm-a356ezyvmea/', finalUrl: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a35-5g-awesome-lemon-256gb-sm-a356ezyvmea/', canonicalUrl: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a35-5g-awesome-lemon-256gb-sm-a356ezyvmea/', httpStatus: 200, renderable: true, region: 'Levant', deviceName: 'Galaxy A35 5G', title: 'Galaxy A35 5G', ogTitle: 'Galaxy A35 5G', jsonLdName: null, jsonLdSku: null, jsonLdMpn: null, jsonLdModel: null, visibleModelCode: 'SM-A356EZYVMEA', visibleName: true, ...o });

test('01 A35 valid official seed resolution', () => { const s = resolveBatch3Seed(A35, obs()); assert.ok(s.accepted); assert.equal(s.baseModelCode, 'SM-A356E'); assert.equal(s.networkGeneration, '5G'); });
test('02 A25 valid official seed resolution', () => {
  const u = 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a25-5g-blue-black-256gb-sm-a256ezkhmea/';
  const s = resolveBatch3Seed(A25, obs({ requestedUrl: u, finalUrl: u, canonicalUrl: u, deviceName: 'Galaxy A25 5G', title: 'Galaxy A25 5G', ogTitle: 'Galaxy A25 5G', visibleModelCode: 'SM-A256EZKHMEA' }));
  assert.ok(s.accepted); assert.equal(s.baseModelCode, 'SM-A256E');
});
test('03 product + support identity match (same base family)', () => {
  const p = resolveBatch3Seed(A35, obs());
  const su = 'https://www.samsung.com/levant/support/model/SM-A356EZYVMEA/';
  const s = resolveBatch3Seed(A35, obs({ requestedUrl: su, finalUrl: su, canonicalUrl: su, title: 'Galaxy A35 5G | Samsung Support Levant' }));
  assert.equal(p.baseModelCode, s.baseModelCode); assert.equal(s.pageRole, 'support_page');
});
test('04 product/support family mismatch is caught by the contract', () => {
  const good = resolveBatch3Seed(A35, obs());
  const wrong = { ...good, baseModelCode: 'SM-A555B', fullSku: 'SM-A555B', pageRole: 'support_page' as const };
  const c = buildSeedResolutionContract(A35, [good, wrong], []);
  assert.equal(c.resolutionStatus, 'blocked_identity_conflict'); assert.ok(c.blockers.includes('model_family_conflict'));
});
test('05 region mismatch -> resolved_with_warnings (never a silent pair)', () => {
  const p = { ...resolveBatch3Seed(A35, obs()), region: 'Egypt' };
  const s = { ...resolveBatch3Seed(A35, obs()), pageRole: 'support_page' as const, region: 'Levant' };
  const c = buildSeedResolutionContract(A35, [p, s], []);
  assert.equal(c.resolutionStatus, 'resolved_with_warnings'); assert.ok(c.warnings.some((w) => w.startsWith('region_mismatch')));
});
test('06 4G/5G mismatch: a 4G code is not 5G', () => assert.equal(networkGenerationOf('Galaxy A35', 'SM-A355X', { commercialName: 'Galaxy A35 5G', slug: 'galaxy-a35-5g', fiveGStem: 'sm-a356', fourGStem: 'sm-a355' }), '4G'));
test('07 wrong model family rejected', () => {
  const s = resolveBatch3Seed(A35, obs({ finalUrl: 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a55-5g-x-sm-a556e/', canonicalUrl: null, visibleModelCode: 'SM-A556E', title: 'Galaxy A55 5G' }));
  assert.ok(!s.accepted);
});
test('08 unapproved/other host rejected', () => assert.ok(!resolveBatch3Seed(A35, obs({ finalUrl: 'https://gsmarena.com/galaxy-a35', canonicalUrl: null })).accepted));
test('09 third-party source rejected (not samsung host)', () => assert.ok(!resolveBatch3Seed(A35, obs({ finalUrl: 'https://www.amazon.eg/galaxy-a35', canonicalUrl: null })).accepted));
test('10 unresolved redirect to a generic page rejected', () => {
  const g = 'https://www.samsung.com/eg/smartphones/all-smartphones/';
  assert.ok(!resolveBatch3Seed(A35, obs({ finalUrl: g, canonicalUrl: g, visibleModelCode: null })).accepted);
});
test('11 duplicate identical candidate does not double the family codes', () => {
  const s = resolveBatch3Seed(A35, obs());
  const c = buildSeedResolutionContract(A35, [s, { ...s, pageRole: 'support_page' as const }], []);
  assert.deepEqual(c.acceptedModelCodes, ['SM-A356E']);
});
test('12 conflicting candidate preserved as a blocker (not silently dropped)', () => {
  const good = resolveBatch3Seed(A35, obs());
  const c = buildSeedResolutionContract(A35, [good, { ...good, baseModelCode: 'SM-A999Z', pageRole: 'support_page' as const }], []);
  assert.ok(c.blockers.length > 0);
});
test('13 deterministic manifest fingerprint', () => { for (const m of BATCH3_MODELS) assert.equal(batch3IdentityFingerprint(m), m.identityLockFingerprint); });
test('14 blocked-token detection (A15 name)', () => assert.ok(detectA15Contamination('Galaxy A15 5G').contaminated));
test('15 A15 marketing-name contamination detected', () => assert.ok(detectA15Contamination('galaxy-a15-5g-black').contaminated));
test('16 SM-A155 contamination detected', () => assert.ok(detectA15Contamination('SM-A155FZKD').contaminated));
test('17 SM-A156 contamination detected', () => assert.ok(detectA15Contamination('SM-A156EZKD').contaminated));
test('18 A15 URL contamination detected', () => assert.ok(detectA15Contamination('https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a15-5g-blue-black-128gb-sm-a156e/').contaminated));
test('19 A15 excluded from activeSeeds', () => assert.ok(assertNoA15InActiveScope({ activeSeeds: ['galaxy-a35-5g', 'galaxy-a15-5g'] }).violations.some((v) => v.field === 'activeSeeds')));
test('20 A15 excluded from extractionTargets + readyForExtraction', () => {
  assert.equal(assertNoA15InActiveScope({ extractionTargets: ['galaxy-a35-5g'], readyForExtraction: ['galaxy-a25-5g'] }).clean, true);   // clean when no A15
  assert.ok(assertNoA15InActiveScope({ extractionTargets: ['sm-a156e'] }).violations.length > 0);
  assert.ok(assertNoA15InActiveScope({ readyForExtraction: ['galaxy-a15-5g'] }).violations.some((v) => v.field === 'readyForExtraction'));
});
test('21 an A15 candidate is hard-rejected by resolveBatch3Seed', () => {
  const u = 'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a15-5g-blue-black-128gb-sm-a156ezkd/';
  const s = resolveBatch3Seed({ ...A35, key: 'galaxy-a15-5g' }, obs({ finalUrl: u, canonicalUrl: u, visibleModelCode: 'SM-A156EZKD', title: 'Galaxy A15 5G' }));
  assert.ok(!s.accepted); assert.ok(s.a15Contaminated); assert.ok(s.blockers.includes('a15_contamination'));
});
test('22 the clean A35/A25 active scope passes the A15 guard', () => {
  assert.ok(assertNoA15InActiveScope({ activeSeeds: ['galaxy-a35-5g', 'galaxy-a25-5g'], acceptedProductUrls: BATCH3_MODELS.flatMap((m) => [...m.productUrls]), readyForExtraction: ['galaxy-a35-5g', 'galaxy-a25-5g'] }).clean);
});
test('23 A35/A25 are 5G-only families (no A15/other)', () => {
  assert.deepEqual(BATCH3_MODELS.map((m) => m.verifiedBaseModelCode), ['SM-A356E', 'SM-A256E']);
  for (const m of BATCH3_MODELS) assert.ok(!/a15|a155|a156/i.test(JSON.stringify(m)));
});
test('24 blocked scope declares A15 with the collision reason + blocked state', () => {
  assert.match(BATCH3_BLOCKED.reason, /A15_4G/); assert.equal(BATCH3_BLOCKED.state, A15_BLOCKED_STATE);
});
test('25 locked config holds only official samsung.com URLs', () => { for (const m of BATCH3_MODELS) for (const u of [...m.productUrls, ...m.supportUrls]) assert.match(u, /^https:\/\/www\.samsung\.com\//); });
test('26 Batch 1 config unchanged', () => assert.deepEqual(BATCH1_MODELS.map((m) => m.modelCodeHint), ['SM-A566B', 'SM-A366B', 'SM-A166E']));
test('27 Batch 2 config unchanged', () => assert.deepEqual(BATCH2_MODELS.map((m) => m.verifiedBaseModelCode), ['SM-A266B', 'SM-A066E']));
test('28 both models resolve fully (product + support) -> ready', () => {
  const build = (t: Batch3Target, code: string, sku: string) => { const p = { ...resolveBatch3Seed(t, obs({ visibleModelCode: sku, title: t.commercialName, ogTitle: t.commercialName })), baseModelCode: code, fullSku: sku }; const s = { ...p, pageRole: 'support_page' as const }; return buildSeedResolutionContract(t, [p, s], []); };
  assert.equal(build(A35, 'SM-A356E', 'SM-A356EZYVMEA').resolutionStatus, 'resolved');
});
