// GMC — Galaxy S wave PARAMETERIZED tests. Registry-wide identity/host/family/region checks, the safe-approval policy
// reuse, the documented multi-model-comparison-page gaps, and no cross-config contamination. (Galaxy S flagship /specs/
// pages are multi-model comparison tables; the governed extractor refuses per-model attribution from them, so only
// clean single-model pages like the FE extract — a structural gap, recorded not fabricated.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GALAXY_S_WAVE_MODELS, GALAXY_S_COMBINED_PAGE_GAPS } from '../gmc-galaxy-s-master.js';
import { isSamsungHost } from '../gmc-seed-resolve.js';
import { isAutoApprovable, AUTO_APPROVE_FIELDS } from '../gmc-auto-approve.js';
import { GALAXY_A_WAVE_MODELS } from '../gmc-galaxy-a-master.js';
import { BATCH1_MODELS } from '../gmc-batch1-config.js';

test('01 every Galaxy S model: official samsung.com host + SM-Sxxx/SM-Gxxx family + region', () => {
  for (const m of GALAXY_S_WAVE_MODELS) {
    assert.ok(isSamsungHost(m.productUrl), `${m.key} product`);
    if (m.supportUrl) assert.ok(isSamsungHost(m.supportUrl), `${m.key} support`);
    assert.match(m.expectedModelFamily, /^SM-[SG]\d{3}$/, `${m.key} family`);
    assert.equal(m.region, 'Levant');
  }
});
test('02 each product URL is model-specific (its own slug or its own SKU)', () => {
  for (const m of GALAXY_S_WAVE_MODELS) { const slug = m.key.replace('galaxy-', 'galaxy-'); assert.ok(m.productUrl.toLowerCase().includes(slug) || new RegExp(m.expectedModelFamily.toLowerCase()).test(m.productUrl.toLowerCase()), `${m.key} url identity`); }
});
test('03 the registry targets the 7 clean per-model pages (Ultras + FEs), no duplicates', () => {
  assert.equal(GALAXY_S_WAVE_MODELS.length, 7);
  const fams = GALAXY_S_WAVE_MODELS.map((m) => m.expectedModelFamily); assert.equal(fams.length, new Set(fams).size);
});
test('04 the base/+ combined-page gaps are documented (not silently dropped)', () => {
  assert.ok(GALAXY_S_COMBINED_PAGE_GAPS.length >= 8);
  for (const g of GALAXY_S_COMBINED_PAGE_GAPS) { assert.match(g.family, /^SM-S\d{3}$/); assert.match(g.reason, /combined|per-SKU/i); }
});
test('05 Galaxy S families are distinct from Galaxy A (no cross-family collision)', () => {
  const aFams = new Set(GALAXY_A_WAVE_MODELS.map((m) => m.expectedModelFamily));
  for (const m of GALAXY_S_WAVE_MODELS) assert.ok(!aFams.has(m.expectedModelFamily), `${m.expectedModelFamily} not in Galaxy A`);
});
test('06 the safe auto-approval policy is reused unchanged (deterministic fields only)', () => {
  assert.ok(isAutoApprovable({ fieldKey: 'battery_mah', normalizedValue: '4700', confidenceState: 'verified_official_pending_human' }));
  assert.ok(!isAutoApprovable({ fieldKey: 'chipset', normalizedValue: 'x', confidenceState: 'labeled_official_specification' }));
  assert.ok(AUTO_APPROVE_FIELDS.includes('weight_g') && AUTO_APPROVE_FIELDS.includes('display_size_inches'));
});
test('07 Galaxy S25 Ultra / S24 Ultra / S23 Ultra / S22 Ultra + FE line are present as targets', () => {
  const keys = GALAXY_S_WAVE_MODELS.map((m) => m.key);
  for (const k of ['galaxy-s25-ultra', 'galaxy-s24-ultra', 'galaxy-s24-fe', 'galaxy-s23-ultra', 'galaxy-s22-ultra', 'galaxy-s21-fe']) assert.ok(keys.includes(k), k);
});
test('08 Galaxy A / batch configs are untouched by the Galaxy S wave', () => {
  assert.equal(GALAXY_A_WAVE_MODELS.length, 14);
  assert.deepEqual(BATCH1_MODELS.map((m) => m.modelCodeHint), ['SM-A566B', 'SM-A366B', 'SM-A166E']);
});
