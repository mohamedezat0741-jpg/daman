import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-9C: schema guard for migration 122 (Device Accessory Intelligence). Applies the migration to an
// in-memory DB (with a stub mobile_device_profiles) and proves the six fact tables + CHECK/FK/UNIQUE constraints.
// Also a NON-EXECUTING source scan proving the migration is schema-only and touches no business tables. No real DB.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const MIGRATION = 'app/server/db/migrations/122_mobile_device_accessory_intelligence.sql';
const sql = readFileSync(resolve(ROOT, MIGRATION), 'utf8');
// The header/comments intentionally NAME the tables this migration avoids ("no products/stock/raw_specs_json…"),
// so forbidden-content scans run against the comment-stripped SQL (executable statements only).
const code = sql.split('\n').map((l) => { const i = l.indexOf('--'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');

const TABLES = [
  'mobile_device_source_facts', 'mobile_device_box_contents', 'mobile_device_accessory_requirements',
  'mobile_device_fitment_dimensions', 'mobile_device_compatibility_facts', 'mobile_device_accessory_fact_history',
];

function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  // Stub the root profile table the migration references.
  db.exec(`CREATE TABLE mobile_device_profiles (id TEXT PRIMARY KEY);`);
  db.exec(sql);
  db.exec(`INSERT INTO mobile_device_profiles (id) VALUES ('mp1'), ('mp2');`);
  return db;
}
type Val = string | number | null;
const run = (db: DatabaseSync, s: string, ...p: Val[]): void => { (db.prepare(s) as unknown as { run: (...a: Val[]) => unknown }).run(...p); };

test('A. migration creates all six accessory-intelligence tables', () => {
  const db = freshDb();
  const names = new Set((db.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all() as Array<{ name: string }>).map((r) => r.name));
  for (const t of TABLES) assert.ok(names.has(t), `missing table ${t}`);
});

test('B. FK to mobile_device_profiles is enforced (bad profile id rejected; cascade delete works)', () => {
  const db = freshDb();
  assert.throws(() => run(db, `INSERT INTO mobile_device_source_facts (id, mobile_device_profile_id, fact_group, fact_key, fact_value, source_kind, knowledge_status) VALUES ('x','NOPE','charging','k','v','manual_seed','verified')`), /FOREIGN KEY/i);
  run(db, `INSERT INTO mobile_device_source_facts (id, mobile_device_profile_id, fact_group, fact_key, fact_value, source_kind, knowledge_status) VALUES ('s1','mp1','charging','watts','25W','manual_seed','verified')`);
  run(db, `DELETE FROM mobile_device_profiles WHERE id='mp1'`);
  assert.equal((db.prepare(`SELECT COUNT(*) c FROM mobile_device_source_facts WHERE id='s1'`).get() as { c: number }).c, 0, 'cascade delete removes facts');
});

test('C. knowledge_status CHECK rejects invalid values', () => {
  const db = freshDb();
  assert.throws(() => run(db, `INSERT INTO mobile_device_source_facts (id, mobile_device_profile_id, fact_group, fact_key, fact_value, source_kind, knowledge_status) VALUES ('x','mp1','charging','k','v','manual_seed','totally_sure')`), /CHECK/i);
});

test('D. source_kind CHECK rejects invalid values', () => {
  const db = freshDb();
  assert.throws(() => run(db, `INSERT INTO mobile_device_source_facts (id, mobile_device_profile_id, fact_group, fact_key, fact_value, source_kind, knowledge_status) VALUES ('x','mp1','charging','k','v','my_blog','verified')`), /CHECK/i);
});

test('E. confidence_score rejects <0 and >1', () => {
  const db = freshDb();
  for (const bad of [-0.1, 1.5]) {
    assert.throws(() => run(db, `INSERT INTO mobile_device_source_facts (id, mobile_device_profile_id, fact_group, fact_key, fact_value, source_kind, knowledge_status, confidence_score) VALUES ('x','mp1','charging','k','v','manual_seed','verified',${bad})`), /CHECK/i);
  }
});

test('F. box_contents UNIQUE prevents duplicate (profile, item_type, region_norm)', () => {
  const db = freshDb();
  run(db, `INSERT INTO mobile_device_box_contents (id, mobile_device_profile_id, item_type, included_status, region_norm, knowledge_status, source_kind) VALUES ('b1','mp1','charger','not_included','', 'verified','manual_seed')`);
  assert.throws(() => run(db, `INSERT INTO mobile_device_box_contents (id, mobile_device_profile_id, item_type, included_status, region_norm, knowledge_status, source_kind) VALUES ('b2','mp1','charger','included','', 'verified','manual_seed')`), /UNIQUE/i);
  // Different region_norm is allowed.
  run(db, `INSERT INTO mobile_device_box_contents (id, mobile_device_profile_id, item_type, included_status, region_norm, knowledge_status, source_kind) VALUES ('b3','mp1','charger','included','EU','verified','manual_seed')`);
});

test('G. fitment_dimensions require value_text OR value_numeric', () => {
  const db = freshDb();
  assert.throws(() => run(db, `INSERT INTO mobile_device_fitment_dimensions (id, mobile_device_profile_id, dimension_type, knowledge_status, source_kind) VALUES ('d1','mp1','weight_g','verified','manual_seed')`), /CHECK/i);
  run(db, `INSERT INTO mobile_device_fitment_dimensions (id, mobile_device_profile_id, dimension_type, value_numeric, knowledge_status, source_kind) VALUES ('d2','mp1','weight_g',200,'verified','manual_seed')`);
});

test('H. compatibility_facts allow candidate_only but NOT governed_compatible as scope', () => {
  const db = freshDb();
  run(db, `INSERT INTO mobile_device_compatibility_facts (id, mobile_device_profile_id, fact_type, fact_key, fact_value, compatibility_scope, knowledge_status, source_kind) VALUES ('c1','mp1','connector','port','usb_c','candidate_only','derived','manual_seed')`);
  assert.throws(() => run(db, `INSERT INTO mobile_device_compatibility_facts (id, mobile_device_profile_id, fact_type, fact_key, fact_value, compatibility_scope, knowledge_status, source_kind) VALUES ('c2','mp1','connector','port','usb_c','governed_compatible','verified','manual_seed')`), /CHECK/i);
});

test('I. migration is schema-only: no forbidden business tables/fields', () => {
  const forbidden = [
    'INSERT INTO', 'UPDATE ', 'DELETE FROM', 'raw_specs_json',
    'products', 'inventory_balances', 'inventory_movements', 'price_retail', 'price_wholesale', 'cost_price',
    'min_stock', 'qty_on_hand', 'sale_items', 'purchase_orders', 'cashbox', 'customer_ledger', 'ledger',
    'whatsapp', 'campaign', 'telegram', 'coupon', 'invoice', 'checkout', 'mobile_accessory_compatibility',
    'product_mobile_profile_links', 'product_profile_links', 'compatibility_profiles', 'product_graph_edges',
  ];
  for (const f of forbidden) assert.ok(!code.includes(f), `migration must not reference: ${f}`);
});

test('J. migration only creates tables/indexes for the six new tables (no ALTER / no other CREATE TABLE)', () => {
  assert.ok(!/\bALTER\s+TABLE\b/i.test(code), 'no ALTER TABLE');
  assert.ok(!/\bDROP\s+/i.test(code), 'no DROP');
  const created = (code.match(/CREATE TABLE IF NOT EXISTS\s+([a-z_]+)/gi) ?? []).map((m) => m.replace(/CREATE TABLE IF NOT EXISTS\s+/i, ''));
  assert.deepEqual(created.sort(), [...TABLES].sort(), 'migration creates exactly the six accessory-intelligence tables');
});
