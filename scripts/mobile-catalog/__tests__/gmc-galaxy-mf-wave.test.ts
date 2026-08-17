// GMC — Galaxy M + F wave PARAMETERIZED tests. Registry-wide host/family/region checks, M/F isolation (SM-M vs SM-E),
// 4G/5G family separation, safe-approval reuse, deferred recording, and no cross-config contamination.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GALAXY_MF_WAVE_MODELS, GALAXY_MF_DEFERRED } from '../gmc-galaxy-mf-master.js';
import { isSamsungHost } from '../gmc-seed-resolve.js';
import { isAutoApprovable } from '../gmc-auto-approve.js';
import { GALAXY_A_WAVE_MODELS } from '../gmc-galaxy-a-master.js';
import { GALAXY_S_WAVE_MODELS } from '../gmc-galaxy-s-master.js';

test('01 every M/F model: official samsung.com host + family + region + closed net gen', () => {
  for (const m of GALAXY_MF_WAVE_MODELS) {
    assert.ok(isSamsungHost(m.productUrl), `${m.key} product`);
    if (m.supportUrl) assert.ok(isSamsungHost(m.supportUrl), `${m.key} support`);
    assert.match(m.expectedModelFamily, /^SM-[ME]\d{3}$/, `${m.key} family`);
    assert.ok(['5G', '4G'].includes(m.networkGeneration));
    assert.ok(['Levant', 'India', 'Saudi', 'Egypt', 'UAE'].includes(m.region));
  }
});
test('02 M/F isolation: Galaxy M uses SM-M, Galaxy F uses SM-E (no mix)', () => {
  for (const m of GALAXY_MF_WAVE_MODELS) {
    if (m.series === 'M') assert.match(m.expectedModelFamily, /^SM-M/, `${m.key}`);
    if (m.series === 'F') assert.match(m.expectedModelFamily, /^SM-E/, `${m.key}`);
  }
  const mFams = GALAXY_MF_WAVE_MODELS.filter((m) => m.series === 'M').map((m) => m.expectedModelFamily);
  const fFams = GALAXY_MF_WAVE_MODELS.filter((m) => m.series === 'F').map((m) => m.expectedModelFamily);
  for (const f of fFams) assert.ok(!mFams.includes(f), `${f} not shared`);
});
test('03 each product URL slug matches its own model number', () => {
  for (const m of GALAXY_MF_WAVE_MODELS) { const num = m.key.match(/[mf]\d+/)![0]; assert.ok(m.productUrl.toLowerCase().includes(num), `${m.key}`); }
});
test('04 no duplicate family across the M/F registry', () => {
  const fams = GALAXY_MF_WAVE_MODELS.map((m) => m.expectedModelFamily); assert.equal(fams.length, new Set(fams).size);
});
test('05 M/F families are distinct from Galaxy A (SM-A) and Galaxy S (SM-S)', () => {
  for (const m of GALAXY_MF_WAVE_MODELS) { assert.ok(!/^SM-A/.test(m.expectedModelFamily)); assert.ok(!/^SM-S9/.test(m.expectedModelFamily)); }
});
test('06 4G/5G family separation: no family serves both generations', () => {
  const byGen: Record<string, Set<string>> = { '5G': new Set(), '4G': new Set() };
  for (const m of GALAXY_MF_WAVE_MODELS) byGen[m.networkGeneration].add(m.expectedModelFamily);
  for (const f of byGen['4G']) assert.ok(!byGen['5G'].has(f));
});
test('07 safe auto-approval policy reused (deterministic fields only; chipset/charging never auto)', () => {
  assert.ok(isAutoApprovable({ fieldKey: 'battery_mah', normalizedValue: '6000', confidenceState: 'verified_official_pending_human' }));
  assert.ok(!isAutoApprovable({ fieldKey: 'chipset', normalizedValue: 'x', confidenceState: 'labeled_official_specification' }));
  assert.ok(!isAutoApprovable({ fieldKey: 'battery_mah', normalizedValue: '', confidenceState: 'ambiguous_runtime_value' }));
});
test('08 deferred M/F models retain a family + reason (blocked-continuation)', () => {
  assert.ok(GALAXY_MF_DEFERRED.length >= 1);
  for (const d of GALAXY_MF_DEFERRED) { assert.match(d.family, /^SM-[ME]\d{3}$/); assert.ok(d.reason); }
});
test('09 Galaxy A / S registries untouched by the M/F wave', () => {
  assert.equal(GALAXY_A_WAVE_MODELS.length, 14); assert.equal(GALAXY_S_WAVE_MODELS.length, 7);
});
