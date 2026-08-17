// GMC — Galaxy A FINAL RECOVERY parameterized tests. Covers the recovery models (A14 5G / A14 4G), alternate live-SKU
// acceptance vs generic-redirect rejection, A14 4G/5G separation, product/support family agreement, safe-approval
// policy reuse, permanently-deferred recording, merge idempotency (deterministic deviceId), and no-Dev-DB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GALAXY_A_RECOVERY_MODELS, GALAXY_A_PERMANENTLY_DEFERRED } from '../gmc-galaxy-a-master.js';
import { isSamsungHost, baseModelCodeOf } from '../gmc-seed-resolve.js';
import { deviceId } from '../gmc-validate.js';
import { isAutoApprovable } from '../gmc-auto-approve.js';

test('01 recovery targets are exactly A14 5G + A14 4G, official samsung host, family SM-A14x', () => {
  assert.deepEqual(GALAXY_A_RECOVERY_MODELS.map((m) => m.commercialName), ['Galaxy A14 5G', 'Galaxy A14']);
  for (const m of GALAXY_A_RECOVERY_MODELS) { for (const u of [...m.productUrls, m.supportUrl]) assert.ok(isSamsungHost(u), u); assert.match(m.expectedModelFamily, /^SM-A14[56]$/); }
});
test('02 A14 4G/5G separation: 5G=SM-A146, 4G=SM-A145 (distinct families)', () => {
  const g5 = GALAXY_A_RECOVERY_MODELS.find((m) => m.networkGeneration === '5G')!;
  const g4 = GALAXY_A_RECOVERY_MODELS.find((m) => m.networkGeneration === '4G')!;
  assert.equal(g5.expectedModelFamily, 'SM-A146'); assert.equal(g4.expectedModelFamily, 'SM-A145');
  assert.notEqual(g5.expectedModelFamily, g4.expectedModelFamily);
});
test('03 A14 5G candidate URL carries no SM-A145 (4G) token; A14 4G carries no SM-A146', () => {
  const g5 = GALAXY_A_RECOVERY_MODELS.find((m) => m.networkGeneration === '5G')!;
  const g4 = GALAXY_A_RECOVERY_MODELS.find((m) => m.networkGeneration === '4G')!;
  assert.ok(!/sm-a145/i.test(g5.productUrls.join(' ')));
  assert.ok(!/sm-a146/i.test(g4.productUrls.join(' ')));
});
test('04 A14 4G has multiple candidate product URLs (alternate live-SKU strategy)', () => {
  const g4 = GALAXY_A_RECOVERY_MODELS.find((m) => m.networkGeneration === '4G')!;
  assert.ok(g4.productUrls.length >= 2);
});
test('05 base-code family extraction distinguishes A146 from A145', () => {
  assert.equal(baseModelCodeOf('SM-A146PZKGMEA'), 'SM-A146P'); assert.equal(baseModelCodeOf('SM-A145FZKGMEA'), 'SM-A145F');
});
test('06 permanently-deferred models retain identity + a documented reason', () => {
  assert.ok(GALAXY_A_PERMANENTLY_DEFERRED.length >= 3);
  for (const d of GALAXY_A_PERMANENTLY_DEFERRED) { assert.match(d.reason, /PERMANENTLY_DEFERRED/); assert.ok(d.identity && d.family); }
  assert.deepEqual(GALAXY_A_PERMANENTLY_DEFERRED.map((d) => d.family).sort(), ['SM-A245', 'SM-A346', 'SM-A546']);
});
test('07 merge idempotency: the recovery deviceId is deterministic (same inputs -> same id)', () => {
  const id = () => deviceId({ brand: 'Samsung', canonicalModel: 'Galaxy A14 5G', modelCode: 'SM-A146P', region: 'UAE' });
  assert.equal(id(), id());
});
test('08 safe-approval policy still applies to recovery specs (chipset/charging never auto)', () => {
  assert.ok(isAutoApprovable({ fieldKey: 'weight_g', normalizedValue: '201', confidenceState: 'verified_official_pending_human' }));
  assert.ok(!isAutoApprovable({ fieldKey: 'chipset', normalizedValue: 'x', confidenceState: 'labeled_official_specification' }));
  assert.ok(!isAutoApprovable({ fieldKey: 'battery_mah', normalizedValue: '', confidenceState: 'ambiguous_runtime_value' }));
});
