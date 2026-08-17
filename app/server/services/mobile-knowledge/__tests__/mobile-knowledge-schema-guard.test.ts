import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-4A guard: Mobile Knowledge schema (migration 121). NON-EXECUTING, source-text only. It proves the
// reconciled reuse-and-extend design is what shipped: identity (brand/model/family/alias/variant) is REUSED from
// the existing device registry, the six new tables carry only the rich knowledge layer, there are NO price
// columns, the product link carries NO stock columns, and images are URL/source-first (no blind copy).

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root not found from mobile-knowledge-schema-guard');
}
const ROOT = repoRoot();
const MIGRATION = 'app/server/db/migrations/121_mobile_knowledge_foundation.sql';
const sql = readFileSync(resolve(ROOT, MIGRATION), 'utf8');
// SQL with `-- ...` line comments removed, so structural checks never match descriptive comment prose.
const sqlNoComments = sql.split('\n').map((l) => { const i = l.indexOf('--'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');

// Extract a `CREATE TABLE IF NOT EXISTS <name> ( ... );` body by balanced parens.
function tableBody(name: string): string {
  const start = sql.indexOf(`CREATE TABLE IF NOT EXISTS ${name}`);
  assert.ok(start >= 0, `table not found: ${name}`);
  const open = sql.indexOf('(', start);
  let depth = 0;
  for (let i = open; i < sql.length; i += 1) {
    if (sql[i] === '(') depth += 1;
    else if (sql[i] === ')') { depth -= 1; if (depth === 0) return sql.slice(open, i + 1); }
  }
  throw new Error(`unbalanced parens for ${name}`);
}

const TABLES = [
  'mobile_device_profiles',
  'mobile_device_images',
  'mobile_device_sources',
  'product_mobile_profile_links',
  'mobile_device_comparisons_cache',
  'mobile_accessory_compatibility',
];

test('A. migration 121 exists and creates all six mobile-knowledge tables', () => {
  assert.ok(existsSync(resolve(ROOT, MIGRATION)), 'migration 121 missing');
  for (const t of TABLES) assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS ${t}`), `missing table: ${t}`);
});

test('B. profiles REUSE the device registry (FK to device_models, no duplicated identity columns)', () => {
  const body = tableBody('mobile_device_profiles');
  assert.match(body, /device_model_id\s+TEXT\s+NOT NULL/, 'profile must key off device_model_id');
  assert.match(body, /FOREIGN KEY \(device_model_id\) REFERENCES device_models\(id\)/, 'profile must FK to device_models');
  // Identity must NOT be duplicated on the profile — it comes from device_brands/device_models/device_aliases.
  for (const dup of [/\bbrand\s+TEXT/i, /\bmodel\s+TEXT/i, /aliases_json/i, /normalized_brand/i, /normalized_model/i]) {
    assert.doesNotMatch(body, dup, `profile must not duplicate registry identity: ${dup}`);
  }
});

test('C. NO price fields anywhere in the mobile-knowledge schema', () => {
  assert.doesNotMatch(sqlNoComments, /\b(price|cost|retail|wholesale|msrp|amount_egp)\b/i, 'mobile-knowledge schema must carry no price fields');
});

test('D. the product link carries NO stock columns and FKs both product and profile', () => {
  const body = tableBody('product_mobile_profile_links');
  assert.match(body, /FOREIGN KEY \(product_id\) REFERENCES products\(id\)/, 'link must FK to products');
  assert.match(body, /FOREIGN KEY \(mobile_device_profile_id\) REFERENCES mobile_device_profiles\(id\)/, 'link must FK to profiles');
  assert.doesNotMatch(body, /\b(qty|quantity|stock|on_hand|reserved)\b/i, 'product link must not carry stock columns');
});

test('E. images are URL/source-first (image_url + nullable local_path + license_status), no blind copy', () => {
  const body = tableBody('mobile_device_images');
  assert.match(body, /image_url\s+TEXT/, 'images must support image_url');
  assert.match(body, /local_path\s+TEXT\s+NULL/, 'local_path must be nullable (not required)');
  assert.match(body, /license_status[\s\S]*CHECK \(license_status IN \('unknown', 'allowed', 'user_uploaded', 'manual'\)\)/, 'images must track license_status');
  assert.match(body, /FOREIGN KEY \(mobile_device_profile_id\) REFERENCES mobile_device_profiles\(id\)/, 'images must FK to profiles');
});

test('F. sources capture attribution + type + fetched_at + snapshot + confidence', () => {
  const body = tableBody('mobile_device_sources');
  for (const col of ['source_name', 'source_url', 'source_type', 'fetched_at', 'confidence_score', 'raw_snapshot_json']) {
    assert.ok(body.includes(col), `sources missing column: ${col}`);
  }
});

test('G. comparison + accessory tables FK to profiles (knowledge-only, no cart/stock)', () => {
  const cmp = tableBody('mobile_device_comparisons_cache');
  assert.match(cmp, /FOREIGN KEY \(left_profile_id\) REFERENCES mobile_device_profiles\(id\)/, 'comparison must FK left profile');
  assert.match(cmp, /FOREIGN KEY \(right_profile_id\) REFERENCES mobile_device_profiles\(id\)/, 'comparison must FK right profile');
  const acc = tableBody('mobile_accessory_compatibility');
  assert.match(acc, /FOREIGN KEY \(accessory_product_id\) REFERENCES products\(id\)/, 'accessory must FK to products');
  assert.match(acc, /FOREIGN KEY \(mobile_device_profile_id\) REFERENCES mobile_device_profiles\(id\)/, 'accessory must FK to profiles');
  assert.doesNotMatch(acc, /\b(qty|quantity|stock|discount|price)\b/i, 'accessory suggestions must carry no stock/price/discount');
});
