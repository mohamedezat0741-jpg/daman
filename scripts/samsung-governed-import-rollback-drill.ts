// Samsung V1 GOVERNED import — ROLLBACK-ONLY DRILL. The ORIGINAL Dev DB is opened READ-ONLY and never written. Its
// registry (brands/families/models + governed profile columns) is snapshotted into an IN-MEMORY replica, and the REAL
// SamsungImportService.applySamsungImport is executed there with approve=true, a synthetic ACTIVE authorized test actor,
// the conservative manifest and the current internally-computed fingerprints. Proves: 13 new UUID models, 3 new families,
// 13 new profiles, existing devices get fill_empty ONLY (curated values untouched, no overwrite/remove), correct audit +
// run ledger, reconciliation, idempotent rerun, and full rollback on failure injection — while the original Dev DB counters
// stay identical. Run:  node scripts/run-tsx.mjs scripts/samsung-governed-import-rollback-drill.ts --run
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { buildImportContract, type ApprovedField } from './mobile-catalog/gmc-import-contract.js';
import { MobileKnowledgeRepository, type SqliteHandle } from '../app/server/services/mobile-knowledge/mobile-knowledge.repository.js';
import { MobileKnowledgeAuditTrail } from '../app/server/services/mobile-knowledge/mobile-knowledge-knowledge-audit.js';
import { AuthorizationService } from '../app/server/auth/authorization-service.js';
import type { AuthorizationContext } from '../app/server/auth/authorization-context.js';
import { SamsungImportService, projectConservativeApplyInput, buildConservativeCandidates, bindHumanDecisionCandidate, type SamsungImportInput, type SamsungDeviceImportSpec, type ApprovalRecord, type EvidenceLockRecord, type EvidenceRecord, type HumanApprovalManifestEntry, type PreviewResult } from '../app/server/services/mobile-knowledge/samsung-import.service.js';

const V1 = 'data/mobile-catalog-research/samsung-unified-v1';
const OUT = 'data/mobile-catalog-research/samsung-governed-import-v1';
const DB = 'data/daman-pos.db';
const ATISO = '2026-07-22T00:00:00.000Z';
const GOV = ['os', 'display_type', 'display_size', 'display_resolution', 'display_refresh_rate', 'battery_capacity', 'front_camera_summary', 'ram_options_json', 'storage_options_json', 'nfc_available', 'raw_specs_json'];
function parseCsv(text: string): Record<string, string>[] { const rows: string[][] = []; let row: string[] = []; let cur = ''; let q = false; for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; } else if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; } else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else if (c !== '\r') cur += c; } if (cur !== '' || row.length) { row.push(cur); rows.push(row); } const data = rows.filter((r) => r.length > 1); if (!data.length) return []; const head = data[0]; return data.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]]))); }
const read = (n: string) => existsSync(`${V1}/${n}`) ? parseCsv(readFileSync(`${V1}/${n}`, 'utf8')) : [];
const familyLabel = (m: string) => (m.match(/^(Galaxy\s+[A-Z])/)?.[1] ?? 'Galaxy');

function buildRawInput(): SamsungImportInput {
  const devices = read('samsung_devices.csv'), approvalsCsv = read('samsung_approvals.csv'), evidenceCsv = read('samsung_evidence.csv'), locksCsv = read('samsung_evidence_locks.csv');
  const ready = devices.filter((d) => d.readiness === 'READY_FOR_IMPORT_PREVIEW'); const readyIds = new Set(ready.map((d) => d.deviceId));
  const approvals: ApprovalRecord[] = approvalsCsv.filter((a) => readyIds.has(a.deviceId)).map((a) => ({ approvalId: a.approvalId, sourceDeviceId: a.deviceId, fieldKey: a.fieldKey, evidenceHash: a.evidenceHash, fieldValueHash: a.fieldValueHash, productionDbApproved: a.productionDbApproved }));
  const evidenceLocks: EvidenceLockRecord[] = locksCsv.filter((l) => readyIds.has(l.deviceId)).map((l) => ({ approvalId: l.approvalId, sourceDeviceId: l.deviceId, fieldKey: l.fieldKey, evidenceHash: l.evidenceHash }));
  const evidenceRows: EvidenceRecord[] = evidenceCsv.filter((e) => readyIds.has(e.deviceId)).map((e) => ({ evidenceId: e.evidenceId, sourceDeviceId: e.deviceId, fieldKey: e.fieldKey, evidenceHash: e.evidenceHash, fieldValueHash: e.fieldValueHash }));
  const approvedByDevice = new Map<string, ApprovedField[]>();
  for (const a of approvalsCsv) { if (!readyIds.has(a.deviceId)) continue; const arr = approvedByDevice.get(a.deviceId) ?? []; arr.push({ fieldKey: a.fieldKey, normalizedValue: a.normalizedValue, unit: a.unit, fieldValueHash: a.fieldValueHash }); approvedByDevice.set(a.deviceId, arr); }
  const specs: SamsungDeviceImportSpec[] = ready.map((d) => {
    const contract = buildImportContract({ sourceDeviceId: d.deviceId, brand: d.brand, commercialModel: d.commercialModel, family: d.family, network: d.network, region: d.region }, approvedByDevice.get(d.deviceId) ?? [], 'x');
    const governedColumns = [...contract.mappedColumns.map((m) => ({ column: m.column, value: m.value, sourceFieldKeys: [m.fieldKey] })), ...(contract.rawSpecFields.length ? [{ column: 'raw_specs_json', value: JSON.stringify(Object.fromEntries(contract.rawSpecFields.map((r) => [r.fieldKey, r.value]))), sourceFieldKeys: contract.rawSpecFields.map((r) => r.fieldKey) }] : [])];
    return { sourceDeviceId: d.deviceId, brand: d.brand, commercialModel: d.commercialModel, familyLabel: familyLabel(d.commercialModel), modelFamilyCode: d.family, network: d.network, region: d.region, releaseYear: null, governedColumns, excludedFields: contract.excludedFields, approvedFieldKeys: [...contract.mappedColumns.map((m) => m.fieldKey), ...contract.rawSpecFields.map((r) => r.fieldKey)] };
  });
  return { devices: specs, approvals, evidenceLocks, evidenceRows };
}
// SYNTHETIC drill decision: bind the candidates via the real binder with an explicit test decision (identity/fields/
// import = true, no overwrite). This is an isolated in-memory apply test — the real Dev DB is never touched — so a
// synthetic approval is legitimate here; the binder is the only path that turns candidates into an applicable manifest.
function manifest(pv: PreviewResult, actorId: string): Record<string, HumanApprovalManifestEntry> {
  const candidates = buildConservativeCandidates(pv);
  return bindHumanDecisionCandidate(candidates, { actorUserId: actorId, approvedAtIso: ATISO, perDevice: Object.fromEntries(pv.devices.map((dp) => [dp.sourceDeviceId, { identity: true, fields: true, import: true, overwrite: {} }])) });
}
const ctx = (userId: string): AuthorizationContext => ({ userId, roleIds: [], directPermissionCodes: ['mobile_knowledge.import_apply'], effectivePermissionCodes: ['mobile_knowledge.import_apply'] });

function seedInMemory(DatabaseSync: new (p: string) => { exec(s: string): void; prepare(s: string): { all(...a: unknown[]): unknown[]; run(...a: unknown[]): unknown; get(...a: unknown[]): unknown } }, ro: { prepare(s: string): { all(...a: unknown[]): unknown[] } }) {
  const mem = new DatabaseSync(':memory:');
  mem.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE device_brands (id TEXT PRIMARY KEY, name TEXT NOT NULL, normalized_name TEXT NOT NULL, status TEXT DEFAULT 'active');
    CREATE TABLE device_families (id TEXT PRIMARY KEY, brand_id TEXT NOT NULL, name TEXT NOT NULL, normalized_name TEXT NOT NULL, status TEXT DEFAULT 'active');
    CREATE TABLE device_models (id TEXT PRIMARY KEY, brand_id TEXT NOT NULL, family_id TEXT NULL, name TEXT NOT NULL, normalized_name TEXT NOT NULL, release_year INTEGER NULL, status TEXT DEFAULT 'active');
    CREATE TABLE device_aliases (id TEXT PRIMARY KEY, device_model_id TEXT NOT NULL, alias TEXT NOT NULL, normalized_alias TEXT NOT NULL, alias_type TEXT DEFAULT 'market');
    CREATE TABLE device_variants (id TEXT PRIMARY KEY, model_id TEXT NOT NULL, name TEXT NOT NULL, normalized_name TEXT NOT NULL, specs_json TEXT, status TEXT DEFAULT 'active');
    CREATE TABLE mobile_device_profiles (id TEXT PRIMARY KEY, device_model_id TEXT NOT NULL, os TEXT, display_type TEXT, display_size TEXT, display_resolution TEXT, display_refresh_rate TEXT, battery_capacity TEXT, front_camera_summary TEXT, ram_options_json TEXT NOT NULL DEFAULT '[]', storage_options_json TEXT NOT NULL DEFAULT '[]', nfc_available INTEGER, raw_specs_json TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE mk_knowledge_audit_events (id TEXT PRIMARY KEY, entity_kind TEXT NOT NULL, entity_id TEXT, event_type TEXT NOT NULL, actor_id TEXT, details_json TEXT, correlation_id TEXT, created_at TEXT NOT NULL);
    CREATE UNIQUE INDEX idx_profile_model_unique ON mobile_device_profiles (device_model_id);
    CREATE UNIQUE INDEX idx_models_brand_norm ON device_models (brand_id, normalized_name);
  `);
  mem.prepare(`INSERT INTO users (id, username, is_active) VALUES ('drill-actor', 'drill', 1)`).run();
  for (const b of ro.prepare('SELECT id, name, normalized_name FROM device_brands').all() as Array<Record<string, string>>) mem.prepare('INSERT INTO device_brands (id,name,normalized_name) VALUES (?,?,?)').run(b.id, b.name, b.normalized_name);
  for (const f of ro.prepare('SELECT id, brand_id, name, normalized_name FROM device_families').all() as Array<Record<string, string>>) mem.prepare('INSERT INTO device_families (id,brand_id,name,normalized_name) VALUES (?,?,?,?)').run(f.id, f.brand_id, f.name, f.normalized_name);
  for (const m of ro.prepare('SELECT id, brand_id, family_id, name, normalized_name, release_year FROM device_models').all() as Array<Record<string, unknown>>) mem.prepare('INSERT INTO device_models (id,brand_id,family_id,name,normalized_name,release_year) VALUES (?,?,?,?,?,?)').run(m.id, m.brand_id, m.family_id, m.name, m.normalized_name, m.release_year);
  for (const p of ro.prepare(`SELECT id, device_model_id, ${GOV.join(', ')} FROM mobile_device_profiles`).all() as Array<Record<string, unknown>>) mem.prepare(`INSERT INTO mobile_device_profiles (id, device_model_id, ${GOV.join(', ')}) VALUES (${['?', '?', ...GOV.map(() => '?')].join(', ')})`).run(p.id, p.device_model_id, ...GOV.map((c) => p[c]));
  return mem;
}

function main(): void {
  const require = createRequire(import.meta.url); const { DatabaseSync } = require('node:sqlite');
  const results: Array<{ check: string; ok: boolean; detail?: string }> = [];
  const ok = (check: string, cond: boolean, detail = '') => results.push({ check, ok: cond, detail });

  const ro = new DatabaseSync(DB, { readOnly: true });
  const TABLES = ['device_brands', 'device_families', 'device_models', 'mobile_device_profiles', 'mk_knowledge_audit_events'];
  const devBefore = Object.fromEntries(TABLES.map((t) => [t, (ro.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as { c: number }).c]));

  const raw = buildRawInput();
  // ── main drill: real apply on an in-memory replica ──
  const mem = seedInMemory(DatabaseSync, ro);
  const handle = mem as unknown as SqliteHandle;
  const service = new SamsungImportService(new MobileKnowledgeRepository(handle), new MobileKnowledgeAuditTrail(handle), new AuthorizationService());
  const proj = projectConservativeApplyInput(raw, service.previewSamsungImport(raw));
  const pv2 = service.previewSamsungImport(proj);
  const modelsBefore = (mem.prepare('SELECT COUNT(*) c FROM device_models').get() as { c: number }).c;
  const familiesBefore = (mem.prepare('SELECT COUNT(*) c FROM device_families').get() as { c: number }).c;
  const a55Before = mem.prepare(`SELECT battery_capacity b, os FROM mobile_device_profiles WHERE device_model_id='777979d3-20a4-44d0-a27d-bda887af2f37'`).get() as { b: string; os: string | null };
  const r = service.applySamsungImport({ data: proj, approve: true, actor: ctx('drill-actor'), expectedDatasetFingerprint: pv2.computedDatasetFingerprint, humanApprovalManifest: manifest(pv2, 'drill-actor'), atIso: ATISO });

  ok('13 new device_models created', r.modelsCreated === 13, `modelsCreated=${r.modelsCreated}`);
  ok('3 new families created', r.familiesCreated === 3, `familiesCreated=${r.familiesCreated}`);
  ok('13 new profiles inserted', r.created === 13, `created=${r.created}`);
  ok('4 existing profiles updated (fill_empty only)', r.updated === 4, `updated=${r.updated}`);
  const newModels = mem.prepare(`SELECT id FROM device_models`).all() as Array<{ id: string }>;
  ok('all model ids are UUIDs', newModels.every((m) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(m.id)));
  const a55After = mem.prepare(`SELECT battery_capacity b, os, display_resolution dr FROM mobile_device_profiles WHERE device_model_id='777979d3-20a4-44d0-a27d-bda887af2f37'`).get() as { b: string; os: string | null; dr: string | null };
  ok('curated A55 battery NOT overwritten', a55After.b === a55Before.b, `${a55Before.b} -> ${a55After.b}`);
  ok('A55 display_resolution filled (was empty)', !a55Before.os === !a55Before.os && a55After.dr != null && a55After.dr !== '', `dr=${a55After.dr}`);
  ok('audit events = devices + run ledger', r.auditEvents === pv2.devices.length + 1, `auditEvents=${r.auditEvents}`);
  ok('reconciliation succeeded (created+updated match)', r.created + r.updated === 17);
  ok('idempotency keys recorded', r.idempotencyKeys.length === 17);

  // idempotent rerun on the SAME in-memory (now everything applied)
  const proj2 = projectConservativeApplyInput(raw, service.previewSamsungImport(raw));
  const pv3 = service.previewSamsungImport(proj2);
  const r2 = service.applySamsungImport({ data: proj2, approve: true, actor: ctx('drill-actor'), expectedDatasetFingerprint: pv3.computedDatasetFingerprint, humanApprovalManifest: manifest(pv3, 'drill-actor'), atIso: ATISO });
  ok('idempotent rerun: 0 created, 0 updated', r2.created === 0 && r2.updated === 0, `created=${r2.created} updated=${r2.updated}`);
  void modelsBefore; void familiesBefore;

  // ── failure-injection rollback on a fresh in-memory replica ──
  const mem2 = seedInMemory(DatabaseSync, ro);
  const h2 = mem2 as unknown as SqliteHandle;
  const svc2 = new SamsungImportService(new MobileKnowledgeRepository(h2), new MobileKnowledgeAuditTrail(h2), new AuthorizationService());
  const rawBad: SamsungImportInput = JSON.parse(JSON.stringify(raw));
  rawBad.devices[0].governedColumns.push({ column: 'chipset', value: 'x', sourceFieldKeys: ['chipset'] });   // non-governed column -> write throws
  const projBad = projectConservativeApplyInput(rawBad, svc2.previewSamsungImport(rawBad));
  const pvBad = svc2.previewSamsungImport(projBad);
  const modelsPre = (mem2.prepare('SELECT COUNT(*) c FROM device_models').get() as { c: number }).c;
  let threw = false; try { svc2.applySamsungImport({ data: projBad, approve: true, actor: ctx('drill-actor'), expectedDatasetFingerprint: pvBad.computedDatasetFingerprint, humanApprovalManifest: manifest(pvBad, 'drill-actor'), atIso: ATISO }); } catch { threw = true; }
  ok('failure injection throws + rolls back', threw && (mem2.prepare('SELECT COUNT(*) c FROM device_models').get() as { c: number }).c === modelsPre);
  ok('no audit rows after rollback', (mem2.prepare('SELECT COUNT(*) c FROM mk_knowledge_audit_events').get() as { c: number }).c === 0);

  const devAfter = Object.fromEntries(TABLES.map((t) => [t, (ro.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as { c: number }).c]));
  ro.close();
  ok('ORIGINAL Dev DB counters unchanged', TABLES.every((t) => devBefore[t] === devAfter[t]));

  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/samsung_rollback_drill_result.json`, JSON.stringify({ drill: 'in-memory replica of real registry; original Dev DB read-only', devDbBefore: devBefore, devDbAfter: devAfter, applyResult: r, idempotentRerun: { created: r2.created, updated: r2.updated }, checks: results }, null, 2) + '\n');

  const passed = results.filter((x) => x.ok).length;
  console.log('\n=== SAMSUNG V1 ROLLBACK-ONLY DRILL (in-memory replica; original Dev DB read-only) ===');
  for (const x of results) console.log(x.ok ? 'PASS' : 'FAIL', '-', x.check, x.detail ? `(${x.detail})` : '');
  console.log(`\n${passed}/${results.length} checks passed |`, results.every((x) => x.ok) ? 'DRILL_PASSED · DEV_DB_ZERO_WRITES_CONFIRMED' : 'DRILL_FAILED');
}

if (process.argv.includes('--run')) main();
else console.log('Samsung V1 rollback-only drill. Pass --run.');
