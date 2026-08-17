import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const sql = readFileSync(resolve(ROOT, 'app/server/db/migrations/123_mobile_knowledge_source_acquisition_suppliers.sql'), 'utf8');
function freshDb(): DatabaseSync { const db = new DatabaseSync(':memory:'); db.exec('PRAGMA foreign_keys = ON;'); db.exec(sql); return db; }

test('A. migration creates the three onboarding tables', () => {
  const db = freshDb();
  const names = (db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'mobile_knowledge_source_%'`).all() as Array<{ name: string }>).map((r) => r.name);
  for (const t of ['mobile_knowledge_source_suppliers', 'mobile_knowledge_source_mapping_templates', 'mobile_knowledge_source_template_audit']) assert.ok(names.includes(t), `missing ${t}`);
});

test('B. supplier source_kind CHECK rejects invalid, supplier_code is unique when present', () => {
  const db = freshDb();
  db.exec(`INSERT INTO mobile_knowledge_source_suppliers (id, supplier_name, supplier_code, source_kind) VALUES ('s1','A','CODE1','supplier');`);
  assert.throws(() => db.exec(`INSERT INTO mobile_knowledge_source_suppliers (id, supplier_name, source_kind) VALUES ('s2','B','not_a_kind');`), /CHECK|constraint/i);
  assert.throws(() => db.exec(`INSERT INTO mobile_knowledge_source_suppliers (id, supplier_name, supplier_code, source_kind) VALUES ('s3','C','CODE1','supplier');`), /UNIQUE|constraint/i);
  // NULL supplier_code is allowed multiple times (partial unique index).
  db.exec(`INSERT INTO mobile_knowledge_source_suppliers (id, supplier_name, source_kind) VALUES ('s4','D','supplier');`);
  db.exec(`INSERT INTO mobile_knowledge_source_suppliers (id, supplier_name, source_kind) VALUES ('s5','E','supplier');`);
});

test('C. template route_type and source_type CHECKs reject invalid values', () => {
  const db = freshDb();
  db.exec(`INSERT INTO mobile_knowledge_source_mapping_templates (id, template_name, source_type, route_type, mapping_json) VALUES ('t1','T','csv','accessory_facts','{}');`);
  assert.throws(() => db.exec(`INSERT INTO mobile_knowledge_source_mapping_templates (id, template_name, source_type, route_type, mapping_json) VALUES ('t2','T','csv','products_create','{}');`), /CHECK|constraint/i);
  assert.throws(() => db.exec(`INSERT INTO mobile_knowledge_source_mapping_templates (id, template_name, source_type, route_type, mapping_json) VALUES ('t3','T','exe','accessory_facts','{}');`), /CHECK|constraint/i);
});

test('D. template audit action CHECK and schema-only (no business tables)', () => {
  const db = freshDb();
  db.exec(`INSERT INTO mobile_knowledge_source_template_audit (id, action) VALUES ('a1','used');`);
  assert.throws(() => db.exec(`INSERT INTO mobile_knowledge_source_template_audit (id, action) VALUES ('a2','delete_all');`), /CHECK|constraint/i);
  // migration must not create any product/stock/price/POS/compatibility table.
  for (const forbidden of ['products', 'compatibility_profiles', 'inventory_balances', 'sales', 'cashbox_transactions']) {
    assert.ok(!sql.includes(`CREATE TABLE IF NOT EXISTS ${forbidden}`) && !sql.includes(`CREATE TABLE ${forbidden}`), `migration must not create ${forbidden}`);
  }
});
