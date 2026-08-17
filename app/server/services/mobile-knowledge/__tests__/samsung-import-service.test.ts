// Samsung V1 governed import service — hermetic security-hardening tests over an in-memory registry replica (NEVER the
// Dev DB). Proves: no trusted approvalLockOk (integrity is internal + exact), internally-computed dataset/device/
// idempotency fingerprints, content-bound human-approval manifest, actor authorization against the real users table +
// permission registry, field-level overwrite/removal policy, all-or-nothing rollback, idempotent rerun, zero preview
// writes. apply is exercised ONLY against in-memory DBs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeRepository } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeAuditTrail } from '../mobile-knowledge-knowledge-audit.js';
import { AuthorizationService } from '../../../auth/authorization-service.js';
import type { AuthorizationContext } from '../../../auth/authorization-context.js';
import { SamsungImportService, computeColumnFingerprint, projectConservativeApplyInput, buildConservativeCandidates, bindHumanDecisionCandidate, type SamsungImportInput, type SamsungDeviceImportSpec, type ApprovalRecord, type EvidenceLockRecord, type EvidenceRecord, type HumanApprovalManifestEntry, type DevicePreview, type PreviewResult } from '../samsung-import.service.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ATISO = '2026-07-22T00:00:00.000Z';

function freshDb(opts: { uniqueModel?: boolean } = {}): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT NOT NULL, full_name TEXT NOT NULL DEFAULT '', password_hash TEXT NOT NULL DEFAULT '', is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE device_brands (id TEXT PRIMARY KEY, name TEXT NOT NULL, normalized_name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now')));
    CREATE TABLE device_families (id TEXT PRIMARY KEY, brand_id TEXT NOT NULL, name TEXT NOT NULL, normalized_name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active');
    CREATE TABLE device_models (id TEXT PRIMARY KEY, brand_id TEXT NOT NULL, family_id TEXT NULL, name TEXT NOT NULL, normalized_name TEXT NOT NULL, release_year INTEGER NULL, status TEXT NOT NULL DEFAULT 'active');
    CREATE TABLE device_aliases (id TEXT PRIMARY KEY, device_model_id TEXT NOT NULL, alias TEXT NOT NULL, normalized_alias TEXT NOT NULL, alias_type TEXT NOT NULL DEFAULT 'market');
    CREATE TABLE device_variants (id TEXT PRIMARY KEY, model_id TEXT NOT NULL, name TEXT NOT NULL, normalized_name TEXT NOT NULL, specs_json TEXT, status TEXT NOT NULL DEFAULT 'active');
    CREATE TABLE mobile_device_profiles (id TEXT PRIMARY KEY, device_model_id TEXT NOT NULL, os TEXT NULL, display_type TEXT NULL, display_size TEXT NULL, display_resolution TEXT NULL, display_refresh_rate TEXT NULL, battery_capacity TEXT NULL, front_camera_summary TEXT NULL, ram_options_json TEXT NOT NULL DEFAULT '[]', storage_options_json TEXT NOT NULL DEFAULT '[]', nfc_available INTEGER NULL, raw_specs_json TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE mk_knowledge_audit_events (id TEXT PRIMARY KEY, entity_kind TEXT NOT NULL, entity_id TEXT, event_type TEXT NOT NULL, actor_id TEXT, details_json TEXT, correlation_id TEXT, created_at TEXT NOT NULL);
    CREATE UNIQUE INDEX idx_profile_model_unique ON mobile_device_profiles (device_model_id);
  `);
  if (opts.uniqueModel !== false) db.exec('CREATE UNIQUE INDEX idx_models_brand_norm ON device_models (brand_id, normalized_name);');
  db.exec(`INSERT INTO users (id, username, is_active) VALUES ('u-admin', 'admin', 1), ('u-inactive', 'inactive', 0), ('u-noperm', 'noperm', 1);`);
  db.exec(`INSERT INTO device_brands (id, name, normalized_name) VALUES ('brand-samsung', 'Samsung', 'samsung');`);
  db.exec(`INSERT INTO device_families (id, brand_id, name, normalized_name) VALUES ('fam-a', 'brand-samsung', 'Galaxy A', 'galaxy a');`);
  db.exec(`INSERT INTO device_models (id, brand_id, family_id, name, normalized_name, release_year) VALUES ('model-a55', 'brand-samsung', 'fam-a', 'Galaxy A55 5G', 'galaxy a55 5g', 2024);`);
  // existing A55 profile: battery filled (5000 mAh), os EMPTY -> lets us exercise unchanged / overwrite / fill_empty.
  db.exec(`INSERT INTO mobile_device_profiles (id, device_model_id, os, battery_capacity) VALUES ('prof-a55', 'model-a55', NULL, '5000 mAh');`);
  return db;
}
const handle = (db: DatabaseSync): SqliteHandle => db as unknown as SqliteHandle;
const svc = (db: DatabaseSync) => new SamsungImportService(new MobileKnowledgeRepository(handle(db)), new MobileKnowledgeAuditTrail(handle(db)), new AuthorizationService());
const count = (db: DatabaseSync, t: string) => (db.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as { c: number }).c;
const ctx = (userId: string, perms: string[] = ['mobile_knowledge.import_apply']): AuthorizationContext => ({ userId, roleIds: [], directPermissionCodes: perms, effectivePermissionCodes: perms });

interface FieldSpec { fieldKey: string; column: string; value: string | null }
const DEFAULT_FIELDS: FieldSpec[] = [{ fieldKey: 'battery_mah', column: 'battery_capacity', value: '5000 mAh' }, { fieldKey: 'operating_system', column: 'os', value: 'Android 14' }];
interface DeviceBundle { spec: SamsungDeviceImportSpec; approvals: ApprovalRecord[]; locks: EvidenceLockRecord[]; evidence: EvidenceRecord[] }
function device(sourceDeviceId: string, commercialModel: string, fields: FieldSpec[] = DEFAULT_FIELDS, over: Partial<SamsungDeviceImportSpec> = {}): DeviceBundle {
  const eh = (f: string) => `eh_${sourceDeviceId}_${f}`; const fv = (f: string) => `fv_${sourceDeviceId}_${f}`;
  const familyLabel = (commercialModel.match(/^(Galaxy\s+[A-Z])/)?.[1] ?? 'Galaxy');
  return {
    spec: { sourceDeviceId, brand: 'Samsung', commercialModel, familyLabel, modelFamilyCode: 'SM-XXXX', network: '5G', region: 'Egypt', releaseYear: 2024, governedColumns: fields.map((f) => ({ column: f.column, value: f.value, sourceFieldKeys: [f.fieldKey] })), excludedFields: [], approvedFieldKeys: fields.map((f) => f.fieldKey), ...over },
    approvals: fields.map((f) => ({ approvalId: `ap_${sourceDeviceId}_${f.fieldKey}`, sourceDeviceId, fieldKey: f.fieldKey, evidenceHash: eh(f.fieldKey), fieldValueHash: fv(f.fieldKey), productionDbApproved: 'false' })),
    locks: fields.map((f) => ({ approvalId: `ap_${sourceDeviceId}_${f.fieldKey}`, sourceDeviceId, fieldKey: f.fieldKey, evidenceHash: eh(f.fieldKey) })),
    evidence: fields.map((f) => ({ evidenceId: `ev_${sourceDeviceId}_${f.fieldKey}`, sourceDeviceId, fieldKey: f.fieldKey, evidenceHash: eh(f.fieldKey), fieldValueHash: fv(f.fieldKey) })),
  };
}
function input(bundles: DeviceBundle[]): SamsungImportInput {
  return { devices: bundles.map((b) => b.spec), approvals: bundles.flatMap((b) => b.approvals), evidenceLocks: bundles.flatMap((b) => b.locks), evidenceRows: bundles.flatMap((b) => b.evidence) };
}
// build a valid content-bound manifest from a completed preview.
function manifest(pv: PreviewResult, actorId: string, over: (dp: DevicePreview) => Partial<HumanApprovalManifestEntry> = () => ({})): Record<string, HumanApprovalManifestEntry> {
  return Object.fromEntries(pv.devices.map((dp) => [dp.sourceDeviceId, {
    sourceDeviceId: dp.sourceDeviceId, reviewedDatasetFingerprint: pv.computedDatasetFingerprint, reviewedDeviceFingerprint: dp.deviceFingerprint, reviewedTargetFingerprint: pv.targetFingerprint,
    reviewedTargetModelId: dp.targetModelId, reviewedExpectedAction: dp.action, reviewedFieldKeys: dp.approvedFieldKeys, reviewedEvidenceHashes: dp.evidenceHashes,
    human_identity_approved: true, human_fields_approved: true, human_import_approved: true, human_overwrite_approvals: {}, approvedByActorId: actorId, approvedAtIso: ATISO, ...over(dp),
  }]));
}
const applyArgs = (db: DatabaseSync, inp: SamsungImportInput, actorId = 'u-admin', over: (dp: DevicePreview) => Partial<HumanApprovalManifestEntry> = () => ({})) => {
  const pv = svc(db).previewSamsungImport(inp);
  return { data: inp, approve: true as const, actor: ctx(actorId), expectedDatasetFingerprint: pv.computedDatasetFingerprint, humanApprovalManifest: manifest(pv, actorId, over), atIso: ATISO, pv };
};

// ── Issue 1: internal integrity, no boolean bypass ──
test('01 SamsungDeviceImportSpec has NO approvalLockOk property (type + runtime)', () => {
  const b = device('a56', 'Galaxy A56 5G');
  assert.ok(!('approvalLockOk' in b.spec));
});
test('02 valid exact approval/lock/evidence passes integrity', () => {
  const pv = svc(freshDb()).previewSamsungImport(input([device('a56', 'Galaxy A56 5G')]));
  assert.equal(pv.devices[0].approvalIntegrityOk, true); assert.deepEqual(pv.devices[0].approvalIntegrityViolations, []);
});
test('03 forged productionDbApproved=true cannot bypass (blocked)', () => {
  const b = device('a56', 'Galaxy A56 5G'); b.approvals[0].productionDbApproved = 'true';
  const pv = svc(freshDb()).previewSamsungImport(input([b]));
  assert.equal(pv.devices[0].approvalIntegrityOk, false); assert.ok(pv.devices[0].approvalIntegrityViolations.includes('production_db_approved_not_false')); assert.equal(pv.devices[0].action, 'blocked');
});
test('04 approval without a lock fails', () => { const b = device('a56', 'Galaxy A56 5G'); b.locks = []; const pv = svc(freshDb()).previewSamsungImport(input([b])); assert.ok(pv.devices[0].approvalIntegrityViolations.includes('approval_without_matching_lock')); });
test('05 orphan lock fails', () => { const b = device('a56', 'Galaxy A56 5G'); b.locks.push({ approvalId: 'ghost', sourceDeviceId: 'a56', fieldKey: 'battery_mah', evidenceHash: 'x' }); const pv = svc(freshDb()).previewSamsungImport(input([b])); assert.ok(pv.devices[0].approvalIntegrityViolations.includes('orphan_lock')); });
test('06 evidence hash mismatch fails', () => { const b = device('a56', 'Galaxy A56 5G'); b.evidence[0].evidenceHash = 'WRONG'; const pv = svc(freshDb()).previewSamsungImport(input([b])); assert.ok(pv.devices[0].approvalIntegrityViolations.includes('evidence_hash_mismatch')); });
test('07 fieldValueHash mismatch fails', () => { const b = device('a56', 'Galaxy A56 5G'); b.evidence[0].fieldValueHash = 'WRONG'; const pv = svc(freshDb()).previewSamsungImport(input([b])); assert.ok(pv.devices[0].approvalIntegrityViolations.includes('field_value_hash_mismatch')); });
test('08 approval for a non-imported field fails', () => {
  const b = device('a56', 'Galaxy A56 5G'); b.approvals.push({ approvalId: 'ap_extra', sourceDeviceId: 'a56', fieldKey: 'stray_field', evidenceHash: 'e', fieldValueHash: 'f', productionDbApproved: 'false' });
  const pv = svc(freshDb()).previewSamsungImport(input([b])); assert.ok(pv.devices[0].approvalIntegrityViolations.includes('approval_field_not_imported'));
});
test('09 imported field without an approval fails', () => {
  const b = device('a56', 'Galaxy A56 5G'); b.spec.approvedFieldKeys = [...b.spec.approvedFieldKeys, 'camera_mp'];
  const pv = svc(freshDb()).previewSamsungImport(input([b])); assert.ok(pv.devices[0].approvalIntegrityViolations.includes('imported_field_without_approval'));
});

// ── Issue 2: internal fingerprints ──
test('10 caller cannot forge dataset fingerprint (SamsungImportInput has no datasetFingerprint field)', () => {
  const inp = input([device('a56', 'Galaxy A56 5G')]) as unknown as Record<string, unknown>;
  assert.ok(!('datasetFingerprint' in inp));
});
test('11 a field value change changes the computed dataset fingerprint', () => {
  const db = svc(freshDb());
  const f1 = db.previewSamsungImport(input([device('a56', 'Galaxy A56 5G')])).computedDatasetFingerprint;
  const f2 = db.previewSamsungImport(input([device('a56', 'Galaxy A56 5G', [{ fieldKey: 'battery_mah', column: 'battery_capacity', value: '4000 mAh' }])])).computedDatasetFingerprint;
  assert.notEqual(f1, f2);
});
test('12 a target-resolution change changes the fingerprint (existing vs new model)', () => {
  const db = svc(freshDb());
  const fExisting = db.previewSamsungImport(input([device('a55', 'Galaxy A55 5G')])).computedDatasetFingerprint;
  const fNew = db.previewSamsungImport(input([device('a55', 'Galaxy A99 5G')])).computedDatasetFingerprint;
  assert.notEqual(fExisting, fNew);
});
test('13 device fingerprint is computed internally from governed columns', () => {
  const pv = svc(freshDb()).previewSamsungImport(input([device('a56', 'Galaxy A56 5G')]));
  assert.equal(pv.devices[0].deviceFingerprint, computeColumnFingerprint(DEFAULT_FIELDS.map((f) => ({ column: f.column, value: f.value }))));
});
test('14 idempotency key is computed internally (non-empty, deterministic)', () => {
  const a = svc(freshDb()).previewSamsungImport(input([device('a56', 'Galaxy A56 5G')])).devices[0].idempotencyKey;
  const b = svc(freshDb()).previewSamsungImport(input([device('a56', 'Galaxy A56 5G')])).devices[0].idempotencyKey;
  assert.equal(a, b); assert.ok(a.length === 64);
});

// ── Issue 3: content-bound manifest ──
test('15 manifest field-list mismatch => stale', () => {
  const db = freshDb(); const a = applyArgs(db, input([device('a56', 'Galaxy A56 5G')]), 'u-admin', () => ({ reviewedFieldKeys: ['tampered'] }));
  assert.throws(() => svc(db).applySamsungImport(a), /human_approval_manifest_stale/);
});
test('16 manifest evidence-hash mismatch => stale', () => {
  const db = freshDb(); const a = applyArgs(db, input([device('a56', 'Galaxy A56 5G')]), 'u-admin', () => ({ reviewedEvidenceHashes: ['tampered'] }));
  assert.throws(() => svc(db).applySamsungImport(a), /human_approval_manifest_stale/);
});
test('17 manifest target UUID mismatch => stale', () => {
  const db = freshDb(); const a = applyArgs(db, input([device('a55', 'Galaxy A55 5G')]), 'u-admin', () => ({ reviewedTargetModelId: 'WRONG', human_overwrite_approvals: {} }));
  assert.throws(() => svc(db).applySamsungImport(a), /human_approval_manifest_stale/);
});
test('18 manifest expected-action mismatch => stale', () => {
  const db = freshDb(); const a = applyArgs(db, input([device('a56', 'Galaxy A56 5G')]), 'u-admin', () => ({ reviewedExpectedAction: 'update_profile' }));
  assert.throws(() => svc(db).applySamsungImport(a), /human_approval_manifest_stale/);
});
test('19 manifest actor mismatch => actor_manifest_mismatch', () => {
  const db = freshDb(); const inp = input([device('a56', 'Galaxy A56 5G')]); const pv = svc(db).previewSamsungImport(inp);
  const m = manifest(pv, 'someone-else');
  assert.throws(() => svc(db).applySamsungImport({ data: inp, approve: true, actor: ctx('u-admin'), expectedDatasetFingerprint: pv.computedDatasetFingerprint, humanApprovalManifest: m, atIso: ATISO }), /actor_manifest_mismatch/);
});

// ── Issue 4: actor authorization ──
test('20 missing actor => actor_not_found', () => {
  const db = freshDb(); const a = applyArgs(db, input([device('a56', 'Galaxy A56 5G')]));
  assert.throws(() => svc(db).applySamsungImport({ ...a, actor: ctx('') }), /actor_not_found/);
});
test('21 nonexistent actor => actor_not_found', () => {
  const db = freshDb(); const a = applyArgs(db, input([device('a56', 'Galaxy A56 5G')]), 'ghost');
  assert.throws(() => svc(db).applySamsungImport(a), /actor_not_found/);
});
test('22 inactive actor => actor_inactive', () => {
  const db = freshDb(); const a = applyArgs(db, input([device('a56', 'Galaxy A56 5G')]), 'u-inactive');
  assert.throws(() => svc(db).applySamsungImport(a), /actor_inactive/);
});
test('23 unauthorized actor (no permission) => actor_unauthorized', () => {
  const db = freshDb(); const a = applyArgs(db, input([device('a56', 'Galaxy A56 5G')]), 'u-noperm');
  assert.throws(() => svc(db).applySamsungImport({ ...a, actor: ctx('u-noperm', ['dashboard.view']) }), /actor_unauthorized/);
});
test('24 authorized active actor passes preflight + applies', () => {
  const db = freshDb(); const a = applyArgs(db, input([device('a56', 'Galaxy A56 5G')]));
  const r = svc(db).applySamsungImport(a); assert.equal(r.created, 1); assert.equal(r.actorUserId, 'u-admin');
});
test('25 system actor id not backed by a real active user => actor_not_found', () => {
  const db = freshDb(); const a = applyArgs(db, input([device('a56', 'Galaxy A56 5G')]), 'system');
  assert.throws(() => svc(db).applySamsungImport({ ...a, actor: ctx('system') }), /actor_not_found/);
});

// ── Issue 5: field-level update policy (A55 existing: battery filled, os empty) ──
test('26 unchanged field is skipped (whole-device idempotent when all unchanged)', () => {
  const db = freshDb();
  const pv = svc(db).previewSamsungImport(input([device('a55', 'Galaxy A55 5G', [{ fieldKey: 'battery_mah', column: 'battery_capacity', value: '5000 mAh' }])]));
  assert.equal(pv.devices[0].fieldDiffs[0].diffAction, 'unchanged'); assert.equal(pv.devices[0].action, 'skip_idempotent');
});
test('27 empty target field => fill_empty (allowed after fields approval)', () => {
  const db = freshDb();
  const a = applyArgs(db, input([device('a55', 'Galaxy A55 5G', [{ fieldKey: 'operating_system', column: 'os', value: 'Android 14' }])]));
  assert.equal(a.pv.devices[0].fieldDiffs[0].diffAction, 'fill_empty');
  const r = svc(db).applySamsungImport(a); assert.equal(r.updated, 1);
  assert.equal((db.prepare(`SELECT os FROM mobile_device_profiles WHERE device_model_id='model-a55'`).get() as { os: string }).os, 'Android 14');
});
test('28 existing value => overwrite_existing + requiresOverwriteApproval', () => {
  const db = freshDb();
  const pv = svc(db).previewSamsungImport(input([device('a55', 'Galaxy A55 5G', [{ fieldKey: 'battery_mah', column: 'battery_capacity', value: '4900 mAh' }])]));
  assert.equal(pv.devices[0].fieldDiffs[0].diffAction, 'overwrite_existing');
  assert.deepEqual(pv.devices[0].overwriteFieldsRequiringApproval, ['battery_capacity']);
});
test('29 overwrite WITHOUT per-field approval => BLOCKED_EXISTING_VALUE_OVERWRITE', () => {
  const db = freshDb();
  const a = applyArgs(db, input([device('a55', 'Galaxy A55 5G', [{ fieldKey: 'battery_mah', column: 'battery_capacity', value: '4900 mAh' }])]));
  assert.throws(() => svc(db).applySamsungImport(a), /BLOCKED_EXISTING_VALUE_OVERWRITE/);
  assert.equal((db.prepare(`SELECT battery_capacity b FROM mobile_device_profiles WHERE device_model_id='model-a55'`).get() as { b: string }).b, '5000 mAh');
});
test('30 overwrite WITH exact per-field approval => applies', () => {
  const db = freshDb();
  const a = applyArgs(db, input([device('a55', 'Galaxy A55 5G', [{ fieldKey: 'battery_mah', column: 'battery_capacity', value: '4900 mAh' }])]), 'u-admin', () => ({ human_overwrite_approvals: { battery_capacity: true } }));
  const r = svc(db).applySamsungImport(a); assert.equal(r.updated, 1);
  assert.equal((db.prepare(`SELECT battery_capacity b FROM mobile_device_profiles WHERE device_model_id='model-a55'`).get() as { b: string }).b, '4900 mAh');
});
test('31 null/empty over an existing value => remove_value, blocked', () => {
  const db = freshDb();
  const a = applyArgs(db, input([device('a55', 'Galaxy A55 5G', [{ fieldKey: 'battery_mah', column: 'battery_capacity', value: '' }])]));
  assert.equal(a.pv.devices[0].fieldDiffs[0].diffAction, 'remove_value');
  assert.throws(() => svc(db).applySamsungImport(a), /BLOCKED_EXISTING_VALUE_REMOVAL/);
});

// ── Issue 6 + transaction ──
test('32 all-or-nothing rollback on mid-batch failure (no partial import)', () => {
  const db = freshDb();
  const good = device('a56', 'Galaxy A56 5G');
  const bad = device('a57', 'Galaxy A57 5G', [{ fieldKey: 'chipset', column: 'chipset', value: 'x' }]);   // not a governed column
  const a = applyArgs(db, input([good, bad]));
  const beforeModels = count(db, 'device_models');
  assert.throws(() => svc(db).applySamsungImport(a), /governed_column_not_allowed/);
  assert.equal(count(db, 'device_models'), beforeModels); assert.equal(count(db, 'mk_knowledge_audit_events'), 0);
});
test('33 idempotent rerun: second apply skips, no duplicate', () => {
  const db = freshDb(); const inp = input([device('a56', 'Galaxy A56 5G')]);
  const a1 = applyArgs(db, inp); svc(db).applySamsungImport(a1);
  const profiles = count(db, 'mobile_device_profiles');
  const a2 = applyArgs(db, inp); assert.equal(a2.pv.devices[0].action, 'skip_idempotent');
  const r2 = svc(db).applySamsungImport(a2); assert.equal(r2.skipped, 1); assert.equal(r2.created, 0); assert.equal(count(db, 'mobile_device_profiles'), profiles);
});
test('34 preview writes zero rows', () => {
  const db = freshDb(); const tables = ['device_brands', 'device_families', 'device_models', 'mobile_device_profiles', 'mk_knowledge_audit_events'];
  const before = tables.map((t) => count(db, t));
  svc(db).previewSamsungImport(input([device('a56', 'Galaxy A56 5G'), device('a55', 'Galaxy A55 5G', [{ fieldKey: 'operating_system', column: 'os', value: 'Android 14' }])]));
  assert.deepEqual(tables.map((t) => count(db, t)), before);
});
test('35 apply creates model+profile with a UUID device_model_id; rich audit event per device + run ledger', () => {
  const db = freshDb(); const a = applyArgs(db, input([device('a56', 'Galaxy A56 5G')]));
  const r = svc(db).applySamsungImport(a);
  assert.equal(r.created, 1); assert.equal(r.modelsCreated, 1); assert.equal(r.auditEvents, 2);   // 1 device + 1 run ledger
  const model = db.prepare(`SELECT id FROM device_models WHERE normalized_name='galaxy a56 5g'`).get() as { id: string };
  assert.ok(UUID_RE.test(model.id));
  const ev = db.prepare(`SELECT details_json d FROM mk_knowledge_audit_events WHERE event_type='samsung_import_device_applied'`).get() as { d: string };
  const details = JSON.parse(ev.d);
  for (const k of ['datasetFingerprint', 'targetFingerprint', 'deviceFingerprint', 'idempotencyKey', 'oldValuesHash', 'newValuesHash', 'approvedFieldKeys', 'evidenceHashes', 'humanApprovalManifestHash', 'expectedAction', 'actorUserId']) assert.ok(k in details, `audit detail: ${k}`);
  assert.ok(db.prepare(`SELECT 1 FROM mk_knowledge_audit_events WHERE event_type='samsung_import_run'`).get(), 'run ledger event present');
});
test('36 stale dataset fingerprint (recomputed) blocks apply', () => {
  const db = freshDb(); const a = applyArgs(db, input([device('a56', 'Galaxy A56 5G')]));
  assert.throws(() => svc(db).applySamsungImport({ ...a, expectedDatasetFingerprint: 'FORGED' }), /stale_dataset_fingerprint/);
});

// ── Conservative projection + rollback drill (A55 existing: battery filled, os empty) ──
// an existing device carrying BOTH an overwrite (battery) and a fill_empty (os) column.
const mixedA55 = () => device('a55', 'Galaxy A55 5G', [{ fieldKey: 'battery_mah', column: 'battery_capacity', value: '4900 mAh' }, { fieldKey: 'operating_system', column: 'os', value: 'Android 14' }]);
test('37 conservative projection keeps fill_empty, drops overwrite (into excludedFields)', () => {
  const db = freshDb(); const inp = input([mixedA55()]); const pv = svc(db).previewSamsungImport(inp);
  const proj = projectConservativeApplyInput(inp, pv);
  const d = proj.devices[0];
  assert.deepEqual(d.governedColumns.map((c) => c.column), ['os']);        // only fill_empty kept
  assert.deepEqual(d.approvedFieldKeys, ['operating_system']);
  assert.ok(d.excludedFields.includes('battery_mah'));                     // dropped overwrite field -> excluded
});
test('38 conservative projection drops a device that has NO fill_empty column (absent)', () => {
  const db = freshDb(); const inp = input([device('a55', 'Galaxy A55 5G', [{ fieldKey: 'battery_mah', column: 'battery_capacity', value: '4900 mAh' }])]);
  const proj = projectConservativeApplyInput(inp, svc(db).previewSamsungImport(inp));
  assert.equal(proj.devices.length, 0); assert.equal(proj.approvals.length, 0);   // device + its approvals removed
});
test('39 re-preview after projection changes fingerprints; the OLD manifest is rejected as stale', () => {
  const db = freshDb(); const inp = input([mixedA55()]);
  const pv1 = svc(db).previewSamsungImport(inp);
  const proj = projectConservativeApplyInput(inp, pv1);
  const pv2 = svc(db).previewSamsungImport(proj);
  assert.notEqual(pv1.computedDatasetFingerprint, pv2.computedDatasetFingerprint);
  // old (pv1) manifest against the projected apply => stale
  const oldManifest = manifest(pv1, 'u-admin');
  assert.throws(() => svc(db).applySamsungImport({ data: proj, approve: true, actor: ctx('u-admin'), expectedDatasetFingerprint: pv2.computedDatasetFingerprint, humanApprovalManifest: oldManifest, atIso: ATISO }), /human_approval_manifest_stale/);
});
test('40 conservative apply writes ONLY fill_empty; curated overwrite value stays untouched', () => {
  const db = freshDb(); const inp = input([mixedA55()]);
  const proj = projectConservativeApplyInput(inp, svc(db).previewSamsungImport(inp));
  const pv2 = svc(db).previewSamsungImport(proj);
  const r = svc(db).applySamsungImport({ data: proj, approve: true, actor: ctx('u-admin'), expectedDatasetFingerprint: pv2.computedDatasetFingerprint, humanApprovalManifest: manifest(pv2, 'u-admin'), atIso: ATISO });
  assert.equal(r.updated, 1);
  const row = db.prepare(`SELECT os, battery_capacity FROM mobile_device_profiles WHERE device_model_id='model-a55'`).get() as { os: string; battery_capacity: string };
  assert.equal(row.os, 'Android 14');            // fill_empty applied
  assert.equal(row.battery_capacity, '5000 mAh'); // curated value NOT overwritten
});
test('41 conservative apply full batch (create + fill_empty update), all-or-nothing, UUID targets', () => {
  const db = freshDb();
  const inp = input([device('a56', 'Galaxy A56 5G'), mixedA55()]);
  const proj = projectConservativeApplyInput(inp, svc(db).previewSamsungImport(inp));
  const pv2 = svc(db).previewSamsungImport(proj);
  const r = svc(db).applySamsungImport({ data: proj, approve: true, actor: ctx('u-admin'), expectedDatasetFingerprint: pv2.computedDatasetFingerprint, humanApprovalManifest: manifest(pv2, 'u-admin'), atIso: ATISO });
  assert.equal(r.created, 1); assert.equal(r.modelsCreated, 1); assert.equal(r.updated, 1);
  assert.ok(UUID_RE.test((db.prepare(`SELECT id FROM device_models WHERE normalized_name='galaxy a56 5g'`).get() as { id: string }).id));
  assert.ok(db.prepare(`SELECT 1 FROM mk_knowledge_audit_events WHERE event_type='samsung_import_run'`).get(), 'run ledger recorded');
});
test('42 idempotent rerun after conservative apply => all skipped, no new rows', () => {
  const db = freshDb(); const inp = input([device('a56', 'Galaxy A56 5G'), mixedA55()]);
  const proj = projectConservativeApplyInput(inp, svc(db).previewSamsungImport(inp));
  const pv2 = svc(db).previewSamsungImport(proj);
  svc(db).applySamsungImport({ data: proj, approve: true, actor: ctx('u-admin'), expectedDatasetFingerprint: pv2.computedDatasetFingerprint, humanApprovalManifest: manifest(pv2, 'u-admin'), atIso: ATISO });
  const models = count(db, 'device_models'), profiles = count(db, 'mobile_device_profiles');
  // rerun: re-preview (now A56 exists) -> A56 skip_idempotent, A55 os now filled -> skip_idempotent
  const proj2 = projectConservativeApplyInput(inp, svc(db).previewSamsungImport(inp));
  const pv3 = svc(db).previewSamsungImport(proj2);
  const r = svc(db).applySamsungImport({ data: proj2, approve: true, actor: ctx('u-admin'), expectedDatasetFingerprint: pv3.computedDatasetFingerprint, humanApprovalManifest: manifest(pv3, 'u-admin'), atIso: ATISO });
  assert.equal(r.created, 0); assert.equal(r.updated, 0);
  assert.equal(count(db, 'device_models'), models); assert.equal(count(db, 'mobile_device_profiles'), profiles);
});
test('43 failure injection => full rollback, in-memory replica unchanged', () => {
  const db = freshDb();
  const good = device('a56', 'Galaxy A56 5G');
  const bad = device('a57', 'Galaxy A57 5G', [{ fieldKey: 'chipset', column: 'chipset', value: 'x' }]);   // non-governed column
  const inp = input([good, bad]);
  const proj = projectConservativeApplyInput(inp, svc(db).previewSamsungImport(inp));   // both are new -> pass through
  const pv2 = svc(db).previewSamsungImport(proj);
  const beforeModels = count(db, 'device_models'), beforeProfiles = count(db, 'mobile_device_profiles');
  assert.throws(() => svc(db).applySamsungImport({ data: proj, approve: true, actor: ctx('u-admin'), expectedDatasetFingerprint: pv2.computedDatasetFingerprint, humanApprovalManifest: manifest(pv2, 'u-admin'), atIso: ATISO }), /governed_column_not_allowed/);
  assert.equal(count(db, 'device_models'), beforeModels); assert.equal(count(db, 'mobile_device_profiles'), beforeProfiles);
  assert.equal(count(db, 'mk_knowledge_audit_events'), 0);
});

// ── Human-approval SEMANTICS: candidates are eligibility, NOT approval ──
test('44 buildConservativeCandidates defaults ALL human approvals to false + unbound; eligibility is separate', () => {
  const pv = svc(freshDb()).previewSamsungImport(input([device('a56', 'Galaxy A56 5G')]));
  const [c] = buildConservativeCandidates(pv);
  assert.equal(c.human_identity_approved, false); assert.equal(c.human_fields_approved, false); assert.equal(c.human_import_approved, false);
  assert.equal(c.approvedByActorId, null); assert.equal(c.approvedAtIso, null);
  assert.ok(Object.values(c.human_overwrite_approvals).every((v) => v === false));
  assert.equal(c.candidate_import_eligible, true);   // eligible != approved
});
test('45 a candidate cast as a manifest is rejected at apply (unbound) — eligibility never implies approval', () => {
  const db = freshDb(); const inp = input([device('a56', 'Galaxy A56 5G')]); const pv = svc(db).previewSamsungImport(inp);
  const asManifest = Object.fromEntries(buildConservativeCandidates(pv).map((c) => [c.sourceDeviceId, c as unknown as HumanApprovalManifestEntry]));
  assert.throws(() => svc(db).applySamsungImport({ data: inp, approve: true, actor: ctx('u-admin'), expectedDatasetFingerprint: pv.computedDatasetFingerprint, humanApprovalManifest: asManifest, atIso: ATISO }), /human_approval_manifest_unbound/);
});
test('46 apply rejects a manifest with null approvedByActorId => human_approval_manifest_unbound', () => {
  const db = freshDb(); const a = applyArgs(db, input([device('a56', 'Galaxy A56 5G')]), 'u-admin', () => ({ approvedByActorId: null as unknown as string }));
  assert.throws(() => svc(db).applySamsungImport(a), /human_approval_manifest_unbound/);
});
test('47 apply rejects a manifest with null approvedAtIso => human_approval_manifest_unbound', () => {
  const db = freshDb(); const a = applyArgs(db, input([device('a56', 'Galaxy A56 5G')]), 'u-admin', () => ({ approvedAtIso: null as unknown as string }));
  assert.throws(() => svc(db).applySamsungImport(a), /human_approval_manifest_unbound/);
});
test('48 bindHumanDecisionCandidate requires an actor and a timestamp (no defaults)', () => {
  const pv = svc(freshDb()).previewSamsungImport(input([device('a56', 'Galaxy A56 5G')]));
  const cands = buildConservativeCandidates(pv);
  const dec = { identity: true, fields: true, import: true };
  assert.throws(() => bindHumanDecisionCandidate(cands, { actorUserId: '', approvedAtIso: ATISO, perDevice: { a56: dec } }), /bind_requires_actor/);
  assert.throws(() => bindHumanDecisionCandidate(cands, { actorUserId: 'u-admin', approvedAtIso: '', perDevice: { a56: dec } }), /bind_requires_timestamp/);
});
test('49 bindHumanDecisionCandidate never implicitly approves: a device without an explicit decision is omitted', () => {
  const pv = svc(freshDb()).previewSamsungImport(input([device('a56', 'Galaxy A56 5G'), device('a36', 'Galaxy A36 5G')]));
  const cands = buildConservativeCandidates(pv);
  const bound = bindHumanDecisionCandidate(cands, { actorUserId: 'u-admin', approvedAtIso: ATISO, perDevice: { [pv.devices[0].sourceDeviceId]: { identity: true, fields: true, import: true } } });
  assert.equal(Object.keys(bound).length, 1);   // only the explicitly-decided device is present
  assert.equal(bound[pv.devices[0].sourceDeviceId].human_import_approved, true);
});
test('50 an explicit bound decision (via binder) applies; research approvals alone never do', () => {
  const db = freshDb(); const inp = input([device('a56', 'Galaxy A56 5G')]); const pv = svc(db).previewSamsungImport(inp);
  const bound = bindHumanDecisionCandidate(buildConservativeCandidates(pv), { actorUserId: 'u-admin', approvedAtIso: ATISO, perDevice: { [pv.devices[0].sourceDeviceId]: { identity: true, fields: true, import: true } } });
  const r = svc(db).applySamsungImport({ data: inp, approve: true, actor: ctx('u-admin'), expectedDatasetFingerprint: pv.computedDatasetFingerprint, humanApprovalManifest: bound, atIso: ATISO });
  assert.equal(r.created, 1);
});
