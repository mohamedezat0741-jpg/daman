import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-9H guard: the controlled accessory-intelligence seed pack is knowledge-only and safe. NON-EXECUTING
// JSON scan. It must carry NO price/stock/inventory/POS/sales/invoice/purchase/cashbox/ledger fields, no product
// ids, no messaging, no image download, no network/scrape, no dev-DB path, and no SQL. Every fact row must be
// source-stamped with knowledgeStatus + confidenceScore(0..1); derived facts must cite derivedFrom; a candidate
// fact is never labelled governed_compatible; the pack stays small (<=5 profiles).

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const SEED = 'docs/mobile-knowledge/mobile-knowledge-accessory-intelligence-seed.json';
const rawText = readFileSync(resolve(ROOT, SEED), 'utf8');
const seed = JSON.parse(rawText) as {
  packId: string; version: number; sourceKind: string; sourceRef: string; profiles: Array<Record<string, unknown>>;
};

function everyKey(node: unknown, out: string[]): void {
  if (Array.isArray(node)) { for (const n of node) everyKey(n, out); }
  else if (node && typeof node === 'object') { for (const k of Object.keys(node as object)) { out.push(k); everyKey((node as Record<string, unknown>)[k], out); } }
}
const allKeys = (() => { const out: string[] = []; everyKey(seed, out); return out; })();
const FACT_ARRAYS = ['sourceFacts', 'boxContents', 'accessoryRequirements', 'fitmentDimensions', 'compatibilityFacts'] as const;
function allFactRows(): Array<Record<string, unknown>> {
  const rows: Array<Record<string, unknown>> = [];
  for (const p of seed.profiles) for (const arr of FACT_ARRAYS) for (const r of (p[arr] as Array<Record<string, unknown>> ?? [])) rows.push(r);
  return rows;
}

test('file exists and parses', () => {
  assert.ok(existsSync(resolve(ROOT, SEED)), 'seed file must exist');
  assert.ok(Array.isArray(seed.profiles), 'seed must have profiles');
  assert.equal(seed.sourceKind, 'manual_seed');
});

test('A. no forbidden business / money / stock / POS / product-id keys anywhere', () => {
  const forbiddenKey = /^(price|cost|retail|wholesale|msrp|stock|qty|quantity|inventory|sku|barcode|supplier_?id|purchase|sale|discount|coupon|cashbox|ledger|invoice|payment|pos|product_?id|productid|image|imageurl|download)/i;
  for (const k of allKeys) assert.ok(!forbiddenKey.test(k), `seed carries a forbidden field: ${k}`);
});

test('B. no price/stock/POS/messaging/product-id tokens in the raw text', () => {
  assert.doesNotMatch(rawText, /"(price|cost|retail|wholesale|stock|qty|quantity|inventory|sku|barcode|supplier_?id|purchase|sale|discount|coupon|cashbox|invoice|payment|ledger|product_?id|productId)"\s*:/i, 'no money/stock/product-id keys');
  assert.doesNotMatch(rawText, /whatsapp|campaign|telegram|send_message/i, 'no messaging/marketing');
  assert.doesNotMatch(rawText, /addToInvoice|addToCart|auto_add_to_invoice|auto_create_product/i, 'no auto-add/invoice/create concept');
});

test('C. no network / image download / scrape / dev-DB / SQL artifacts', () => {
  assert.doesNotMatch(rawText, /\bfetch\b|\baxios\b|https?:\/\/|XMLHttpRequest/i, 'no network');
  assert.doesNotMatch(rawText, /scrape|mobizil|gsmarena|onlineLookup|data:image|createWriteStream|download/i, 'no scrape/image download');
  assert.doesNotMatch(rawText, /daman-pos\.db|DAMAN_DB_PATH|DAMAN_DATA_DIR/i, 'no dev-DB path reference');
  assert.doesNotMatch(rawText, /\bINSERT\b|\bUPDATE\b|\bDELETE\b|\bDROP\b|\bALTER\b|\bCREATE TABLE\b/i, 'no SQL mutation instructions');
});

test('D. pack is small and controlled (<=5 profiles), stamped with a controlled sourceRef', () => {
  assert.ok(seed.profiles.length <= 5, 'pack must stay small (<=5 profiles)');
  assert.equal(seed.sourceRef, 'controlled-accessory-intelligence-seed');
});

test('E. every fact row is source-stamped: knowledgeStatus + confidenceScore(0..1) + source context', () => {
  const STATUS = new Set(['verified', 'derived', 'unknown', 'needs_review', 'conflict']);
  const rows = allFactRows();
  assert.ok(rows.length > 0, 'pack must contain fact rows');
  for (const r of rows) {
    assert.ok(STATUS.has(String(r.knowledgeStatus)), `row has a valid knowledgeStatus (got ${r.knowledgeStatus})`);
    const c = r.confidenceScore;
    assert.ok(typeof c === 'number' && c >= 0 && c <= 1, `confidenceScore must be 0..1 (got ${c})`);
    assert.ok(typeof r.sourceRef === 'string' && r.sourceRef.trim().length > 0, 'every fact row must carry source context (sourceRef)');
  }
});

test('F. unverified facts are conservative: unknown/needs_review carry confidence <= 0.5', () => {
  for (const r of allFactRows()) {
    const s = String(r.knowledgeStatus);
    if (s === 'unknown' || s === 'needs_review') assert.ok(Number(r.confidenceScore) <= 0.5, `unverified fact must have confidence <= 0.5 (got ${r.confidenceScore})`);
  }
  // The pack deliberately includes at least one unknown and one needs_review row (no-guessing evidence).
  assert.ok(allFactRows().some((r) => r.knowledgeStatus === 'unknown'), 'pack includes an unknown fact');
  assert.ok(allFactRows().some((r) => r.knowledgeStatus === 'needs_review'), 'pack includes a needs_review fact');
});

test('G. derived compatibility facts cite derivedFrom', () => {
  for (const p of seed.profiles) {
    for (const f of (p.compatibilityFacts as Array<Record<string, unknown>> ?? [])) {
      if (String(f.knowledgeStatus) === 'derived') assert.ok(f.derivedFrom != null, 'a derived compatibility fact must cite derivedFrom');
    }
  }
});

test('H. no candidate fact is ever labelled governed_compatible (governed lives only in Compatibility Studio)', () => {
  assert.ok(!rawText.includes('governed_compatible'), 'the pack must never carry governed_compatible');
  for (const p of seed.profiles) {
    for (const f of (p.compatibilityFacts as Array<Record<string, unknown>> ?? [])) {
      assert.notEqual(String(f.compatibilityScope), 'governed_compatible', 'compatibilityScope must never be governed_compatible');
    }
  }
});
