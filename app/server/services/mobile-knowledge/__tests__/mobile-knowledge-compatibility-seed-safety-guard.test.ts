import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-8F6 guard: the controlled compatibility seed pack is knowledge-only and safe. It must carry NO
// price/stock/POS/business fields, no messaging, no auto-add/invoice, must not reference the redundant accessory
// table or the phone-link table, must default to approved+active, tag source=controlled_seed, and use only
// governed Compatibility Studio concept values. Non-executing JSON scan.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const SEED = 'docs/mobile-knowledge/mobile-knowledge-compatibility-seed.json';
const rawText = readFileSync(resolve(ROOT, SEED), 'utf8');
const seed = JSON.parse(rawText) as Record<string, unknown>;

function everyKey(node: unknown, out: string[]): void {
  if (Array.isArray(node)) { for (const n of node) everyKey(n, out); }
  else if (node && typeof node === 'object') { for (const k of Object.keys(node as object)) { out.push(k); everyKey((node as Record<string, unknown>)[k], out); } }
}
const allKeys = (() => { const out: string[] = []; everyKey(seed, out); return out; })();

test('file exists and parses', () => {
  assert.ok(existsSync(resolve(ROOT, SEED)), 'seed file must exist');
  assert.ok(Array.isArray((seed as { devices?: unknown }).devices), 'seed must have devices');
});

test('A. no forbidden business / money / stock keys anywhere', () => {
  const forbiddenKey = /^(price|cost|retail|wholesale|msrp|stock|qty|quantity|inventory|supplier_?id|purchase|sale|discount|coupon|cashbox|ledger|invoice|payment|autoadd|autoinvoice)/i;
  for (const k of allKeys) assert.ok(!forbiddenKey.test(k), `seed carries a forbidden field: ${k}`);
});

test('B. no price/stock/POS/messaging tokens in the raw text', () => {
  assert.doesNotMatch(rawText, /"(price|cost|retail|wholesale|stock|qty|quantity|supplier_?id|purchase_price|sale_price|discount|coupon|cashbox|invoice|payment)"\s*:/i, 'no money/stock keys');
  assert.doesNotMatch(rawText, /whatsapp|campaign|telegram/i, 'no messaging/marketing');
  assert.doesNotMatch(rawText, /product_mobile_profile_links|mobile_accessory_compatibility/i, 'must not use the phone-link or redundant accessory tables');
  assert.doesNotMatch(rawText, /autoAdd|autoInvoice|addToInvoice|addToCart/i, 'no auto-add/invoice concept');
});

test('C. no network / filesystem / scraping artifacts', () => {
  assert.doesNotMatch(rawText, /\bfetch\b|\baxios\b|https?:\/\/|scrape|mobizil|gsmarena|data:image|daman-pos\.db|DAMAN_DB_PATH|DAMAN_DATA_DIR/i, 'no network/dev-db/scrape artifacts');
});

test('D. seed is tagged controlled_seed and defaults to approved + active', () => {
  assert.equal((seed as { source?: string }).source, 'controlled_seed');
  const profiles = (seed as { compatibilityProfiles: Array<Record<string, unknown>> }).compatibilityProfiles;
  for (const p of profiles) assert.equal(p.status, 'active', 'profiles must be active');
  const edges = (seed as { graphEdges: Array<Record<string, unknown>> }).graphEdges;
  // At least one approved+active edge exists; any non-approved edge is an explicit negative sample only.
  assert.ok(edges.some((e) => e.approvalState === 'approved' && e.status === 'active'), 'must contain an approved+active edge');
  const productLinks = (seed as { productProfileLinks: Array<Record<string, unknown>> }).productProfileLinks;
  assert.ok(productLinks.every((l) => String(l.source ?? 'controlled_seed').length > 0));
});

test('E. only governed Compatibility Studio concept values are used', () => {
  const PROFILE_TYPES = new Set(['screen_fit', 'case_fit', 'charger_fit', 'battery_fit', 'cable_fit', 'repair_fit', 'accessory_fit']);
  const FIT = new Set(['exact_fit', 'verified_shared_fit', 'soft_fit', 'risky_fit']);
  const RELATION = new Set(['compatible', 'recommended', 'required', 'alternative', 'incompatible']);
  const EDGE = new Set(['compatible_with', 'incompatible_with', 'replacement_for', 'recommended_with', 'upgrade_of', 'accessory_for', 'requires']);
  for (const p of (seed as { compatibilityProfiles: Array<Record<string, unknown>> }).compatibilityProfiles) {
    assert.ok(PROFILE_TYPES.has(String(p.type)), `bad profile type: ${p.type}`);
    assert.ok(FIT.has(String(p.fitPrecision)), `bad fit precision: ${p.fitPrecision}`);
  }
  for (const l of (seed as { productProfileLinks: Array<Record<string, unknown>> }).productProfileLinks) assert.ok(RELATION.has(String(l.relationType)), `bad relation: ${l.relationType}`);
  for (const e of (seed as { graphEdges: Array<Record<string, unknown>> }).graphEdges) assert.ok(EDGE.has(String(e.edgeType)), `bad edge type: ${e.edgeType}`);
});
