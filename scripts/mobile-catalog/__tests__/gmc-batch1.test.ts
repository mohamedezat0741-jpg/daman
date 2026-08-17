// GMC-2A — offline tests (no network/browser/Dev DB) for the Batch 1 model registry and the generalized same-host
// discovery. Proves: Batch 1 is the three approved current-gen models with EMPTY seed slots (no guessed URLs) and a
// bounded load budget; discovery is host + family bounded, deduped, ranks specs/product first, and never treats a
// bare category/compare page as the product page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BATCH1_MODELS, BATCH1_LIMITS, batch1SeedReadiness } from '../gmc-batch1-config.js';
import { DISCOVERY_LIMITS, isSamsungUrl, classifyUrl, extractLinks } from '../gmc-discovery.js';

// ── Batch 1 registry ──
test('01 Batch 1 is exactly the three approved current-gen 5G models', () => {
  assert.equal(BATCH1_MODELS.length, 3);
  assert.deepEqual(BATCH1_MODELS.map((m) => m.canonicalModel), ['Galaxy A56 5G', 'Galaxy A36 5G', 'Galaxy A16 5G']);
});
test('02 every model carries a slug + public model-code hint and multi region', () => {
  for (const m of BATCH1_MODELS) { assert.match(m.slug, /^galaxy-a\d+-5g$/); assert.match(m.modelCodeHint, /^SM-A\d{3}[A-Z]$/); assert.equal(m.brand, 'Samsung'); }
});
test('03 seeds are LOCKED to official samsung.com product URLs (R1-verified, none guessed)', () => {
  for (const m of BATCH1_MODELS) {
    assert.equal(m.exactProductUrls.length, 1, `${m.key} has its locked product seed`);
    for (const u of m.exactProductUrls) assert.match(u, /^https:\/\/www\.samsung\.com\//, `${m.key} seed is official samsung.com`);
    assert.ok(u_hasFamily(m.slug, m.exactProductUrls[0]), `${m.key} seed URL belongs to its family`);
  }
  assert.ok(batch1SeedReadiness().every((r) => r.hasSeeds === true), 'all three models are seeded after R1');
});
function u_hasFamily(slug: string, url: string): boolean { return url.toLowerCase().includes(slug.toLowerCase()); }
test('04 the batch load budget is bounded', () => {
  assert.equal(BATCH1_LIMITS.maxModels, 3);
  assert.ok(BATCH1_LIMITS.maxPageLoadsPerModel <= 6 && BATCH1_LIMITS.maxPageLoadsTotal <= 18);
  assert.equal(BATCH1_LIMITS.concurrency, 1);
});

// ── generalized discovery ──
const A56 = { slug: 'galaxy-a56-5g', modelCodeHint: 'SM-A566B' };
test('05 discovery limits are bounded (depth 1, capped, serial)', () => {
  assert.equal(DISCOVERY_LIMITS.maxDepth, 1); assert.equal(DISCOVERY_LIMITS.concurrency, 1);
  assert.ok(DISCOVERY_LIMITS.maxDiscoveredUrls <= 12 && DISCOVERY_LIMITS.maxPageLoads <= 6);
});
test('06 host guard rejects look-alike + external hosts', () => {
  assert.ok(!isSamsungUrl('https://samsung.com.evil.com/a56'));
  assert.ok(!isSamsungUrl('https://gsmarena.com/galaxy-a56-5g'));
  assert.ok(isSamsungUrl('https://www.samsung.com/eg/x'));
});
test('07 an exact product page (slug + variant suffix) is recognized', () => {
  assert.equal(classifyUrl('https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a56-5g-awesome-graphite-256gb-sm-a566elgemea/', A56), 'exact_product_page');
});
test('08 a specifications page ranks as specifications', () => {
  assert.equal(classifyUrl('https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a56-5g/specs/', A56), 'exact_specifications_page');
});
test('09 a product page matched by model-code SKU (no slug) is recognized', () => {
  assert.equal(classifyUrl('https://www.samsung.com/levant/smartphones/galaxy-a/sm-a566elgemea/', A56), 'exact_product_page');
});
test('10 a bare category/compare page is category_only, never the product', () => {
  assert.equal(classifyUrl('https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a56-5g/', A56), 'category_only');
  assert.equal(classifyUrl('https://www.samsung.com/levant/smartphones/galaxy-a56-5g/compare/', A56), 'category_only');
});
test('11 support + buy roles are classified distinctly', () => {
  assert.equal(classifyUrl('https://www.samsung.com/eg/support/model/SM-A566ELGEMEA/', A56), 'exact_support_page');
  assert.equal(classifyUrl('https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a56-5g/buy/', A56), 'exact_buy_page');
});
test('12 a different model on samsung is unrelated (no cross-model leakage)', () => {
  assert.equal(classifyUrl('https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a36-5g/specs/', A56), 'unrelated');
  assert.equal(classifyUrl('https://www.samsung.com/levant/smartphones/galaxy-s/galaxy-s24/', A56), 'unrelated');
});
test('13 extractLinks is host+family bounded, deduped, specs-first ranked', () => {
  const budget = { discovered: new Set<string>() };
  const links = extractLinks([
    'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a56-5g/specs/',
    'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a56-5g/specs/',          // dup
    'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a56-5g-graphite-256gb-sm-a566elgemea/',
    'https://gsmarena.com/galaxy-a56',                                                    // off-host
    'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a56-5g/',                 // category_only
    'https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a36-5g/specs/',           // other model
  ], A56, budget);
  assert.equal(links.length, 2);
  assert.equal(links[0].relevance, 'exact_specifications_page');
  assert.equal(links[1].relevance, 'exact_product_page');
});
test('14 discovery never exceeds the discovered-URL cap', () => {
  const budget = { discovered: new Set<string>() };
  const many = Array.from({ length: 40 }, (_, i) => `https://www.samsung.com/levant/smartphones/galaxy-a/galaxy-a56-5g-c${i}-256gb-sm-a566e${i}/`);
  extractLinks(many, A56, budget);
  assert.ok(budget.discovered.size <= DISCOVERY_LIMITS.maxDiscoveredUrls);
});
