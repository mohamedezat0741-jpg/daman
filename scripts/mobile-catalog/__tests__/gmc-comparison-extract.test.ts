// GMC — Galaxy S comparison-page extractor tests, driven by SMALL DOM-structure fixtures (tabs + per-column rows), not
// full HTML. Proves per-column attribution, Ultra/Plus/Base isolation, shared-row ambiguity rejection, no-first-column-
// for-all, per-model evidence + deterministic hashes, mobile/desktop dedup, and per-model pair isolation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractComparison, dedupeComparisonRows, perModelPairs, type ComparisonModel, type ComparisonRow } from '../gmc-comparison-extract.js';
import { mapPairsToSpecs } from '../gmc-extract.js';

// fixture: a 3-model comparison (S24 Ultra / S24+ / S24), each column with its own value
const MODELS: ComparisonModel[] = [
  { commercialName: 'Galaxy S24 Ultra', modelFamily: 'SM-S928', tabId: 'tab-ultra', visibleHeading: 'Galaxy S24 Ultra' },
  { commercialName: 'Galaxy S24+', modelFamily: 'SM-S926', tabId: 'tab-plus', visibleHeading: 'Galaxy S24+' },
  { commercialName: 'Galaxy S24', modelFamily: 'SM-S921', tabId: 'tab-base', visibleHeading: 'Galaxy S24' },
];
const ROWS: ComparisonRow[] = [
  { sectionLabel: 'Battery', fieldLabel: 'Battery Capacity (mAh, Typical)', valuesByTab: { 'tab-ultra': '5000', 'tab-plus': '4900', 'tab-base': '4000' }, domPath: 'spec/battery/0' },
  { sectionLabel: 'Physical', fieldLabel: 'Weight (g)', valuesByTab: { 'tab-ultra': '232', 'tab-plus': '196', 'tab-base': '167' }, domPath: 'spec/physical/1' },
];
const CTX = { sourceUrl: 'https://www.samsung.com/levant/smartphones/galaxy-s24-ultra/specs/', sourceContentHash: 'HC' };

test('01 per-column attribution: each model gets ITS OWN value (no first-column-for-all)', () => {
  const { specs } = extractComparison(MODELS, ROWS, CTX);
  const battery = specs.filter((s) => s.fieldLabel.startsWith('Battery'));
  assert.equal(battery.find((s) => s.commercialModel === 'Galaxy S24 Ultra')!.fieldValue, '5000');
  assert.equal(battery.find((s) => s.commercialModel === 'Galaxy S24+')!.fieldValue, '4900');
  assert.equal(battery.find((s) => s.commercialModel === 'Galaxy S24')!.fieldValue, '4000');
});
test('02 Ultra/Plus/Base isolation: distinct family + heading per spec', () => {
  const { specs } = extractComparison(MODELS, ROWS, CTX);
  const w = specs.filter((s) => s.fieldLabel === 'Weight (g)');
  assert.deepEqual(w.map((s) => `${s.modelFamily}=${s.fieldValue}`).sort(), ['SM-S921=167', 'SM-S926=196', 'SM-S928=232']);
  for (const s of specs) assert.equal(s.visibleHeading, MODELS.find((m) => m.tabId === s.tabId)!.visibleHeading);
});
test('03 every attributed spec carries per-model evidence (heading in the quote) + deterministic hashes', () => {
  const a = extractComparison(MODELS, ROWS, CTX).specs; const b = extractComparison(MODELS, ROWS, CTX).specs;
  assert.equal(a[0].evidenceHash, b[0].evidenceHash); assert.equal(a[0].fieldValueHash, b[0].fieldValueHash);
  assert.match(a[0].evidenceQuote, /Galaxy S24 (Ultra|\+)?/);
  assert.equal(a[0].classification, 'attributed_single_model'); assert.ok(a[0].productionEligible);
});
test('04 a shared/unattributed row is ambiguous for EVERY model (never assigned to first column)', () => {
  const shared: ComparisonRow[] = [{ sectionLabel: 'AI', fieldLabel: 'Galaxy AI', valuesByTab: { all: 'Yes' }, domPath: 'x' }];
  const { specs, ambiguous } = extractComparison(MODELS, shared, CTX);
  assert.equal(specs.length, 0);
  assert.equal(ambiguous.length, 3);
  for (const a of ambiguous) { assert.equal(a.classification, 'ambiguous_multi_model_value'); assert.equal(a.productionEligible, false); }
});
test('05 a missing per-model value is not fabricated', () => {
  const partial: ComparisonRow[] = [{ sectionLabel: 'Battery', fieldLabel: 'Battery Capacity (mAh)', valuesByTab: { 'tab-ultra': '5000' }, domPath: 'x' }];
  const { specs } = extractComparison(MODELS, partial, CTX);
  assert.equal(specs.length, 1); assert.equal(specs[0].commercialModel, 'Galaxy S24 Ultra');
});
test('06 mobile/desktop duplicated rows collapse to one fact', () => {
  const dup = [...ROWS, { ...ROWS[0] }];
  assert.equal(dedupeComparisonRows(dup).length, 2);
});
test('07 per-model pairs feed the governed field mapper WITHOUT mixing models', () => {
  const { specs } = extractComparison(MODELS, ROWS, CTX);
  const ultraPairs = perModelPairs(specs, 'Galaxy S24 Ultra');
  const mapped = mapPairsToSpecs(ultraPairs);
  assert.equal(mapped.specs.find((s) => s.fieldKey === 'weight_g')!.rawValue, '232');   // Ultra weight, not Plus/Base
  const basePairs = perModelPairs(specs, 'Galaxy S24');
  assert.equal(mapPairsToSpecs(basePairs).specs.find((s) => s.fieldKey === 'weight_g')!.rawValue, '167');
});
test('08 SKU identity: each model column binds to its verified SM family (not guessed)', () => {
  for (const m of MODELS) assert.match(m.modelFamily, /^SM-S9\d{2}$/);
  const { specs } = extractComparison(MODELS, ROWS, CTX);
  for (const s of specs) assert.equal(s.modelFamily, MODELS.find((m) => m.commercialName === s.commercialModel)!.modelFamily);
});
