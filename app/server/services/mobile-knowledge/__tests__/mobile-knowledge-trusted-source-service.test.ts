import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MobileKnowledgeTrustedSourceService, normalizeBaseDomain, normalizeSourceName } from '../mobile-knowledge-trusted-source.service.js';

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const MIG124 = readFileSync(resolve(repoRoot(), 'app/server/db/migrations/124_mobile_knowledge_trusted_platform.sql'), 'utf8');
function make() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;'); db.exec(MIG124);
  return { db, svc: new MobileKnowledgeTrustedSourceService({ db: db as never }) };
}
const auditCount = (db: DatabaseSync) => (db.prepare('SELECT COUNT(*) n FROM mk_knowledge_audit_events').get() as { n: number }).n;

test('1. create + normalized identity blocks case/whitespace duplicates (name and domain)', () => {
  const { db, svc } = make();
  const a = svc.createTrustedSource({ sourceName: 'Samsung Official', sourceKind: 'official_vendor', trustTier: 'T0', baseDomain: 'https://www.Samsung.com/eg/', actorId: 'u1' });
  assert.ok(a.id);
  assert.throws(() => svc.createTrustedSource({ sourceName: '  samsung   OFFICIAL ', sourceKind: 'official_vendor', trustTier: 'T0', actorId: 'u1' }), /already exists/);
  assert.throws(() => svc.createTrustedSource({ sourceName: 'Another', sourceKind: 'industry_db', trustTier: 'T1', baseDomain: 'SAMSUNG.COM', actorId: 'u1' }), /already exists/);
  // manual sources without a domain never collide on the NULL domain
  svc.createTrustedSource({ sourceName: 'خبير يدوي 1', sourceKind: 'manual_expert', trustTier: 'T3', actorId: 'u1' });
  svc.createTrustedSource({ sourceName: 'خبير يدوي 2', sourceKind: 'manual_expert', trustTier: 'T3', actorId: 'u1' });
  assert.ok(auditCount(db) >= 3, 'creates audited');
});

test('2. normalization helpers: scheme/www/path/port stripped; name lowercased + collapsed', () => {
  assert.equal(normalizeBaseDomain('https://www.GSMArena.com/phones?x=1'), 'gsmarena.com');
  assert.equal(normalizeBaseDomain('Example.com:8080/'), 'example.com');
  assert.equal(normalizeBaseDomain('  '), null);
  assert.equal(normalizeSourceName('  Samsung   OFFICIAL '), 'samsung official');
});

test('3. lifecycle is create/read/update/activate/deactivate ONLY — no delete API on the service', () => {
  const { db, svc } = make();
  const { id } = svc.createTrustedSource({ sourceName: 'GSMA DB', sourceKind: 'industry_db', trustTier: 'T1', actorId: 'u1' });
  assert.equal(svc.updateTrustedSourceMetadata({ id, trustTier: 'T2', notes: 'ملاحظة', actorId: 'u1' }).updated, true);
  assert.equal(svc.setTrustedSourceActive({ id, isActive: false, actorId: 'u1' }).updated, true);
  assert.equal(svc.listTrustedSources({}).sources.length, 0, 'inactive hidden by default');
  assert.equal(svc.listTrustedSources({ includeInactive: true }).sources.length, 1);
  assert.equal(svc.setTrustedSourceActive({ id, isActive: true, actorId: 'u1' }).updated, true);
  // no delete surface at all
  const api = Object.getOwnPropertyNames(Object.getPrototypeOf(svc));
  assert.ok(!api.some((m) => /delete|remove|purge/i.test(m)), 'service exposes no delete/remove API');
  // and SQL delete is trigger-blocked anyway
  assert.throws(() => db.prepare('DELETE FROM mk_trusted_sources WHERE id = ?').run(id), /cannot be deleted/i);
});

test('4. writes require actorId and valid kind/tier; every write records a knowledge audit event', () => {
  const { db, svc } = make();
  assert.throws(() => svc.createTrustedSource({ sourceName: 'X', sourceKind: 'official_vendor', trustTier: 'T0' } as never), /actorId/);
  assert.throws(() => svc.createTrustedSource({ sourceName: 'X', sourceKind: 'blog', trustTier: 'T0', actorId: 'u1' }), /sourceKind/);
  assert.throws(() => svc.createTrustedSource({ sourceName: 'X', sourceKind: 'official_vendor', trustTier: 'T9', actorId: 'u1' }), /trustTier/);
  const { id } = svc.createTrustedSource({ sourceName: 'X', sourceKind: 'official_vendor', trustTier: 'T0', actorId: 'u7' });
  svc.setTrustedSourceActive({ id, isActive: false, actorId: 'u7' });
  const events = db.prepare(`SELECT event_type AS t, actor_id AS a FROM mk_knowledge_audit_events WHERE entity_id = ? ORDER BY created_at`).all(id) as Array<{ t: string; a: string }>;
  assert.deepEqual(events.map((e) => e.t), ['source_created', 'source_deactivated']);
  assert.ok(events.every((e) => e.a === 'u7'), 'actor recorded');
});
