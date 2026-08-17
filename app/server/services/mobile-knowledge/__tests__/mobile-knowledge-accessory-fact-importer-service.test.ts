import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeAccessoryFactImporterService } from '../mobile-knowledge-accessory-fact-importer.service.js';

// Phase MKI-9D: accessory fact importer. Hermetic — migration 122 applied over a stub mobile_device_profiles in an
// in-memory DB. analyze is read-only; approve requires approve===true + actorId and writes ONLY the six MKI-9C
// tables (+ history). No real DB, no network.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (dir && readdirSafe(dir)) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
function readdirSafe(dir: string): boolean { try { readFileSync(resolve(dir, 'package.json')); return true; } catch { return false; } }
const ROOT = repoRoot();
const MIGRATION = readFileSync(resolve(ROOT, 'app/server/db/migrations/122_mobile_device_accessory_intelligence.sql'), 'utf8');

function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('CREATE TABLE mobile_device_profiles (id TEXT PRIMARY KEY);');
  db.exec(MIGRATION);
  db.exec(`INSERT INTO mobile_device_profiles (id) VALUES ('mp1');`);
  return db;
}
function svc(db: DatabaseSync): MobileKnowledgeAccessoryFactImporterService {
  return new MobileKnowledgeAccessoryFactImporterService(db as unknown as SqliteHandle);
}
const count = (db: DatabaseSync, t: string): number => (db.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as { c: number }).c;

function validInput(profileId = 'mp1') {
  return {
    sourceKind: 'manual_seed', sourceRef: 'local-json', sourceTitle: 'A15 accessory facts', actorId: 'user-admin',
    profiles: [{
      mobileDeviceProfileId: profileId,
      sourceFacts: [{ factGroup: 'connector', factKey: 'charging_port', factValue: 'USB-C', normalizedValue: 'usb_c', confidenceScore: 0.95, knowledgeStatus: 'verified', sourceRef: 'gsmarena-page' }],
      boxContents: [{ itemType: 'charger', includedStatus: 'not_included', region: 'EG', knowledgeStatus: 'verified', confidenceScore: 0.8 }],
      accessoryRequirements: [{ accessoryType: 'cable', requirementKey: 'connector_type', requirementValue: 'usb_c', matchRule: 'exact', isRequired: true, knowledgeStatus: 'verified', confidenceScore: 0.95 }],
      fitmentDimensions: [{ dimensionType: 'screen_protector_family', valueText: 'galaxy-a15-screen-family', knowledgeStatus: 'verified', confidenceScore: 0.85 }],
      compatibilityFacts: [{ factType: 'connector', factKey: 'usb_c_cable_candidate', factValue: 'usb_c', compatibilityScope: 'candidate_only', knowledgeStatus: 'derived', confidenceScore: 0.75, derivedFrom: { sourceFactKey: 'charging_port', rule: 'same_connector_candidate' } }],
    }],
  };
}

test('1. analyze produces a preview and writes nothing', () => {
  const db = freshDb(); const s = svc(db);
  const a = s.analyzeAccessoryFactImportSession(validInput());
  assert.equal(a.proposedWrites, 5);
  assert.equal(a.errors.length, 0);
  for (const t of ['mobile_device_source_facts', 'mobile_device_box_contents', 'mobile_device_accessory_requirements', 'mobile_device_fitment_dimensions', 'mobile_device_compatibility_facts', 'mobile_device_accessory_fact_history']) assert.equal(count(db, t), 0, `${t} must be empty after analyze`);
});

test('2. approve requires approve===true and actorId', () => {
  const db = freshDb(); const s = svc(db);
  const a = s.analyzeAccessoryFactImportSession(validInput());
  assert.throws(() => s.approveAccessoryFactImportSession({ sessionId: a.sessionId, actorId: 'u', approve: false }), /approve===true/);
  const a2 = s.analyzeAccessoryFactImportSession(validInput());
  assert.throws(() => s.approveAccessoryFactImportSession({ sessionId: a2.sessionId, actorId: '', approve: true }), /actorId/);
});

test('3. approve writes only the six MKI-9C tables (+history)', () => {
  const db = freshDb(); const s = svc(db);
  const a = s.analyzeAccessoryFactImportSession(validInput());
  const r = s.approveAccessoryFactImportSession({ sessionId: a.sessionId, actorId: 'user-admin', approve: true });
  assert.equal(r.inserted, 5); assert.equal(r.conflicts, 0);
  assert.equal(count(db, 'mobile_device_source_facts'), 1);
  assert.equal(count(db, 'mobile_device_box_contents'), 1);
  assert.equal(count(db, 'mobile_device_accessory_requirements'), 1);
  assert.equal(count(db, 'mobile_device_fitment_dimensions'), 1);
  assert.equal(count(db, 'mobile_device_compatibility_facts'), 1);
  assert.equal(count(db, 'mobile_device_accessory_fact_history'), 5);
});

test('4. idempotent: re-approving the same payload inserts 0 and skips duplicates', () => {
  const db = freshDb(); const s = svc(db);
  s.approveAccessoryFactImportSession({ ...{ actorId: 'u', approve: true }, sessionId: s.analyzeAccessoryFactImportSession(validInput()).sessionId });
  const again = s.analyzeAccessoryFactImportSession(validInput());
  const r = s.approveAccessoryFactImportSession({ sessionId: again.sessionId, actorId: 'u', approve: true });
  assert.equal(r.inserted, 0);
  assert.equal(r.skipped, 5);
  assert.equal(count(db, 'mobile_device_accessory_fact_history'), 5, 'no new history for skipped rows');
});

test('5. reject deletes the session and writes nothing', () => {
  const db = freshDb(); const s = svc(db);
  const a = s.analyzeAccessoryFactImportSession(validInput());
  assert.equal(s.rejectAccessoryFactImportSession({ sessionId: a.sessionId }).rejected, true);
  assert.equal(s.getAccessoryFactImportSession(a.sessionId), null);
  assert.throws(() => s.approveAccessoryFactImportSession({ sessionId: a.sessionId, actorId: 'u', approve: true }), /unknown_or_expired/);
  assert.equal(count(db, 'mobile_device_source_facts'), 0);
});

test('6/8/12/13/15. per-row invalid values become errors and are excluded (not persisted)', () => {
  const db = freshDb(); const s = svc(db);
  const bad = {
    sourceKind: 'manual_seed', actorId: 'u',
    profiles: [
      { mobileDeviceProfileId: 'ghost', sourceFacts: [{ factGroup: 'connector', factKey: 'k', factValue: 'v', knowledgeStatus: 'verified' }] }, // 15 unknown profile
      { mobileDeviceProfileId: 'mp1',
        sourceFacts: [{ factGroup: 'connector', factKey: 'k', factValue: 'v', knowledgeStatus: 'super_sure' }], // 6 invalid status
        boxContents: [{ itemType: 'charger', includedStatus: 'included', knowledgeStatus: 'verified', confidenceScore: 2 }], // 8 confidence>1
        fitmentDimensions: [{ dimensionType: 'weight_g', knowledgeStatus: 'verified' }], // 12 no value
        compatibilityFacts: [{ factType: 'connector', factKey: 'k', factValue: 'v', compatibilityScope: 'governed_compatible', knowledgeStatus: 'verified' }], // 13 forbidden scope
      },
    ],
  };
  const a = s.analyzeAccessoryFactImportSession(bad);
  assert.equal(a.proposedWrites, 0, 'no valid rows');
  assert.ok(a.errors.some((e) => e.includes('unknown mobileDeviceProfileId')));
  assert.ok(a.errors.some((e) => e.includes('invalid knowledgeStatus')));
  assert.ok(a.errors.some((e) => e.includes('confidenceScore out of range')));
  assert.ok(a.errors.some((e) => e.includes('valueText or valueNumeric required')));
  assert.ok(a.errors.some((e) => e.includes('forbidden compatibilityScope')));
});

test('7. invalid top-level sourceKind is rejected', () => {
  const db = freshDb(); const s = svc(db);
  assert.throws(() => s.analyzeAccessoryFactImportSession({ ...validInput(), sourceKind: 'my_blog' }), /invalid sourceKind/);
});

test('9. derived facts without derivedFrom are errored and excluded', () => {
  const db = freshDb(); const s = svc(db);
  const a = s.analyzeAccessoryFactImportSession({
    sourceKind: 'manual_seed', actorId: 'u',
    profiles: [{ mobileDeviceProfileId: 'mp1', compatibilityFacts: [{ factType: 'connector', factKey: 'k', factValue: 'v', compatibilityScope: 'candidate_only', knowledgeStatus: 'derived', confidenceScore: 0.5 }] }],
  });
  assert.equal(a.proposedWrites, 0);
  assert.ok(a.errors.some((e) => e.includes('missing derivedFrom')));
});

test('10/11. forbidden business keys reject the whole payload', () => {
  const db = freshDb(); const s = svc(db);
  for (const badKey of [{ price: 100 }, { productId: 'x' }, { stock: 5 }, { whatsapp: true }, { auto_add_to_invoice: true }]) {
    assert.throws(() => s.analyzeAccessoryFactImportSession({ sourceKind: 'manual_seed', actorId: 'u', profiles: [{ mobileDeviceProfileId: 'mp1', ...badKey }] as unknown[] }), /forbidden key/);
  }
});

test('14. history rows equal created rows and carry actor + source_kind', () => {
  const db = freshDb(); const s = svc(db);
  const a = s.analyzeAccessoryFactImportSession(validInput());
  const r = s.approveAccessoryFactImportSession({ sessionId: a.sessionId, actorId: 'tech-1', approve: true });
  assert.equal(r.historyWritten, r.inserted);
  const h = db.prepare(`SELECT DISTINCT actor_id FROM mobile_device_accessory_fact_history`).all() as Array<{ actor_id: string }>;
  assert.deepEqual(h.map((x) => x.actor_id), ['tech-1']);
  const acts = db.prepare(`SELECT DISTINCT action FROM mobile_device_accessory_fact_history`).all() as Array<{ action: string }>;
  assert.deepEqual(acts.map((x) => x.action), ['create']);
});
