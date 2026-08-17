// Samsung V1 GOVERNED import — CONSERVATIVE dry-run preview through the REAL hardened service. Opens the Dev DB
// READ-ONLY and passes the REAL evidence package (approvals + evidence-locks + evidence rows) — no trusted boolean /
// fingerprint / idempotency key. Flow: preview#1 (full) -> conservative projection (existing profiles reduced to
// fill_empty-only; overwrite/remove/unchanged dropped) -> preview#2 (re-resolved, re-fingerprinted). Emits the full
// per-column diff, the conservative ELIGIBILITY CANDIDATE (human approvals FALSE, actor/time unbound — never an
// approval), and the final apply plan. applySamsungImport is NEVER called; proves DEV_DB_ZERO_WRITES_CONFIRMED. Run:
//   node scripts/run-tsx.mjs scripts/samsung-governed-import-preview.ts --dry-run
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { buildImportContract, type ApprovedField } from './mobile-catalog/gmc-import-contract.js';
import { MobileKnowledgeRepository, type SqliteHandle } from '../app/server/services/mobile-knowledge/mobile-knowledge.repository.js';
import { SamsungImportService, projectConservativeApplyInput, buildConservativeCandidates, type SamsungDeviceImportSpec, type SamsungImportInput, type ApprovalRecord, type EvidenceLockRecord, type EvidenceRecord } from '../app/server/services/mobile-knowledge/samsung-import.service.js';

const V1 = 'data/mobile-catalog-research/samsung-unified-v1';
const OUT = 'data/mobile-catalog-research/samsung-governed-import-v1';
const DB = 'data/daman-pos.db';
const csv = (rows: (string | number | boolean | null)[][]) => rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\n') + '\n';
function parseCsv(text: string): Record<string, string>[] { const rows: string[][] = []; let row: string[] = []; let cur = ''; let q = false; for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; } else if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; } else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else if (c !== '\r') cur += c; } if (cur !== '' || row.length) { row.push(cur); rows.push(row); } const data = rows.filter((r) => r.length > 1); if (!data.length) return []; const head = data[0]; return data.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]]))); }
const read = (n: string) => existsSync(`${V1}/${n}`) ? parseCsv(readFileSync(`${V1}/${n}`, 'utf8')) : [];
const familyLabel = (m: string) => (m.match(/^(Galaxy\s+[A-Z])/)?.[1] ?? 'Galaxy');

function buildRawInput(): { specs: SamsungDeviceImportSpec[]; approvals: ApprovalRecord[]; evidenceLocks: EvidenceLockRecord[]; evidenceRows: EvidenceRecord[] } {
  const devices = read('samsung_devices.csv');
  const approvalsCsv = read('samsung_approvals.csv');
  const evidenceCsv = read('samsung_evidence.csv');
  const locksCsv = read('samsung_evidence_locks.csv');
  const ready = devices.filter((d) => d.readiness === 'READY_FOR_IMPORT_PREVIEW');
  const readyIds = new Set(ready.map((d) => d.deviceId));
  const approvals: ApprovalRecord[] = approvalsCsv.filter((a) => readyIds.has(a.deviceId)).map((a) => ({ approvalId: a.approvalId, sourceDeviceId: a.deviceId, fieldKey: a.fieldKey, evidenceHash: a.evidenceHash, fieldValueHash: a.fieldValueHash, productionDbApproved: a.productionDbApproved }));
  const evidenceLocks: EvidenceLockRecord[] = locksCsv.filter((l) => readyIds.has(l.deviceId)).map((l) => ({ approvalId: l.approvalId, sourceDeviceId: l.deviceId, fieldKey: l.fieldKey, evidenceHash: l.evidenceHash }));
  const evidenceRows: EvidenceRecord[] = evidenceCsv.filter((e) => readyIds.has(e.deviceId)).map((e) => ({ evidenceId: e.evidenceId, sourceDeviceId: e.deviceId, fieldKey: e.fieldKey, evidenceHash: e.evidenceHash, fieldValueHash: e.fieldValueHash }));
  const approvedByDevice = new Map<string, ApprovedField[]>();
  for (const a of approvalsCsv) { if (!readyIds.has(a.deviceId)) continue; const arr = approvedByDevice.get(a.deviceId) ?? []; arr.push({ fieldKey: a.fieldKey, normalizedValue: a.normalizedValue, unit: a.unit, fieldValueHash: a.fieldValueHash }); approvedByDevice.set(a.deviceId, arr); }
  const specs: SamsungDeviceImportSpec[] = ready.map((d) => {
    const contract = buildImportContract({ sourceDeviceId: d.deviceId, brand: d.brand, commercialModel: d.commercialModel, family: d.family, network: d.network, region: d.region }, approvedByDevice.get(d.deviceId) ?? [], 'unused');
    const governedColumns = [
      ...contract.mappedColumns.map((m) => ({ column: m.column, value: m.value, sourceFieldKeys: [m.fieldKey] })),
      ...(contract.rawSpecFields.length ? [{ column: 'raw_specs_json', value: JSON.stringify(Object.fromEntries(contract.rawSpecFields.map((r) => [r.fieldKey, r.value]))), sourceFieldKeys: contract.rawSpecFields.map((r) => r.fieldKey) }] : []),
    ];
    const approvedFieldKeys = [...contract.mappedColumns.map((m) => m.fieldKey), ...contract.rawSpecFields.map((r) => r.fieldKey)];
    return { sourceDeviceId: d.deviceId, brand: d.brand, commercialModel: d.commercialModel, familyLabel: familyLabel(d.commercialModel), modelFamilyCode: d.family, network: d.network, region: d.region, releaseYear: null, governedColumns, excludedFields: contract.excludedFields, approvedFieldKeys };
  });
  return { specs, approvals, evidenceLocks, evidenceRows };
}

function main(): void {
  const raw = buildRawInput();
  const fullInput: SamsungImportInput = { devices: raw.specs, approvals: raw.approvals, evidenceLocks: raw.evidenceLocks, evidenceRows: raw.evidenceRows };

  const require = createRequire(import.meta.url); const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(DB, { readOnly: true });
  const tableCount = (t: string) => (db.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as { c: number }).c;
  const TABLES = ['device_brands', 'device_families', 'device_models', 'mobile_device_profiles', 'mk_knowledge_audit_events'];
  const before = Object.fromEntries(TABLES.map((t) => [t, tableCount(t)]));

  const service = new SamsungImportService(new MobileKnowledgeRepository(db as unknown as SqliteHandle));
  const preview1 = service.previewSamsungImport(fullInput);                        // full
  const conservativeInput = projectConservativeApplyInput(fullInput, preview1);    // reduce existing -> fill_empty only
  const preview2 = service.previewSamsungImport(conservativeInput);                // re-resolved + re-fingerprinted

  const after = Object.fromEntries(TABLES.map((t) => [t, tableCount(t)]));
  db.close();
  const zeroWrites = TABLES.every((t) => before[t] === after[t]);

  mkdirSync(OUT, { recursive: true });
  // full per-column diff (from preview#1) — the human sees exactly what is skipped/overwrite-blocked.
  const diffCsv: (string | number | boolean | null)[][] = [['sourceDeviceId', 'commercialModel', 'column', 'currentValue', 'proposedValue', 'diffAction', 'requiresOverwriteApproval']];
  for (const dvc of preview1.devices) for (const fd of dvc.fieldDiffs) diffCsv.push([dvc.sourceDeviceId, dvc.commercialModel, fd.column, fd.currentValue, fd.proposedValue, fd.diffAction, fd.requiresOverwriteApproval]);

  // conservative contract + ELIGIBILITY CANDIDATES (from preview#2). NOT human approvals: human_* stay false, unbound.
  const contractCsv: (string | number | boolean | null)[][] = [['sourceDeviceId', 'commercialModel', 'resolution', 'action', 'targetModelId', 'needsModelCreate', 'needsFamilyCreate', 'integrityOk', 'conservativeColumns']];
  const candidates = buildConservativeCandidates(preview2);
  const planDevices: Record<string, unknown>[] = [];
  for (const dvc of preview2.devices) {
    contractCsv.push([dvc.sourceDeviceId, dvc.commercialModel, dvc.resolution, dvc.action, dvc.targetModelId ?? '(new-uuid-on-apply)', dvc.needsModelCreate, dvc.needsFamilyCreate, dvc.approvalIntegrityOk, dvc.fieldDiffs.map((d) => d.column).join('|') || '(new)']);
    planDevices.push({ sourceDeviceId: dvc.sourceDeviceId, commercialModel: dvc.commercialModel, action: dvc.action, targetModelId: dvc.targetModelId, needsFamilyCreate: dvc.needsFamilyCreate, fillEmptyColumns: dvc.hasExistingProfile ? dvc.fieldDiffs.filter((d) => d.diffAction === 'fill_empty').map((d) => d.column) : dvc.fieldDiffs.map((d) => d.column), columnCount: dvc.columnCount });
  }

  // rejected overwrite fields per existing device (from preview#1) — for the plan.
  const rejectedOverwrites = preview1.devices.filter((d) => d.hasExistingProfile).map((d) => ({ sourceDeviceId: d.sourceDeviceId, commercialModel: d.commercialModel, overwriteRejected: d.fieldDiffs.filter((x) => x.diffAction === 'overwrite_existing').map((x) => x.column), removeRejected: d.fieldDiffs.filter((x) => x.diffAction === 'remove_value').map((x) => x.column) }));

  const s = preview2.summary;
  const plan = {
    datasetFingerprint: preview2.computedDatasetFingerprint, targetFingerprint: preview2.targetFingerprint,
    newModels: s.createModelInsertProfile, newProfiles: s.createModelInsertProfile + s.insertProfile, familyCreates: s.parentFamilyCreates,
    existingProfilesFillEmpty: s.updateProfile, overwriteApprovalsRequired: s.overwriteApprovalsRequired, blocked: s.blocked,
    fillEmptyByDevice: planDevices.filter((p) => (p.action === 'update_profile')), rejectedOverwrites,
    actorPermissionRequirement: 'mobile_knowledge.import_apply on an active user; approvedByActorId must equal the executing actor',
    backupRequirement: 'take a Dev DB backup snapshot before any real apply',
    runLedger: { table: 'mk_knowledge_audit_events (INSERT-only)', runEvent: 'samsung_import_run', fields: ['datasetFingerprint', 'targetFingerprint', 'idempotencyKeys', 'actorUserId', 'deviceCount', 'created', 'updated', 'skipped', 'status'], dedicatedTable: 'deferred improvement, NOT a blocker for this conservative batch' },
    rollbackAndReconciliation: 'applySamsungImport runs one runInTransaction: reconciliation (applied===expected) inside the tx, ROLLBACK on any throw; verify post-apply counters vs plan, else restore from backup',
    executed: false,
  };
  const expectedAudit = preview2.devices.length + 1;   // one per applied device + one run-ledger event

  const reconciliation = { readyDevices: raw.specs.length, conservativeDevices: preview2.devices.length, approvalIntegrity: preview2.devices.every((d) => d.approvalIntegrityOk) ? 'OK' : 'BLOCKED', preview1Summary: preview1.summary, preview2Summary: preview2.summary, computedDatasetFingerprint: preview2.computedDatasetFingerprint, targetFingerprint: preview2.targetFingerprint, expectedAuditEvents: expectedAudit, devDbBefore: before, devDbAfter: after, committedWrites: 0, devDbZeroWrites: zeroWrites };

  const files: Record<string, string> = {
    'samsung_existing_profile_diff.csv': csv(diffCsv), 'samsung_conservative_contract.csv': csv(contractCsv),
    // ELIGIBILITY candidate — NOT a human approval. human_* are false and the actor/time are unbound; it CANNOT be applied.
    'samsung_conservative_human_decision_candidate.json': JSON.stringify({ note: 'machine eligibility candidate — NOT a human approval; requires an explicit human decision + a real active authorized actor before apply', policy: 'conservative: new devices eligible; existing devices fill_empty only; all overwrite/remove rejected', humanApprovals: 0, actualImports: 0, devices: candidates }, null, 2) + '\n',
    'samsung_final_apply_plan.json': JSON.stringify(plan, null, 2) + '\n',
    'samsung_reconciliation_preview.json': JSON.stringify(reconciliation, null, 2) + '\n',
  };
  for (const [n, c] of Object.entries(files)) writeFileSync(`${OUT}/${n}`, c);

  console.log('\n=== SAMSUNG V1 CONSERVATIVE CANDIDATES (through real service) ===');
  console.log('preview#1 (full):', JSON.stringify(preview1.summary));
  console.log('preview#2 (conservative):', JSON.stringify(preview2.summary));
  console.log('candidates:', candidates.length, '| human approvals: 0 | actual imports: 0 | approvedByActorId=null, approvedAtIso=null');
  console.log('conservative dataset fingerprint:', preview2.computedDatasetFingerprint.slice(0, 24), '…');
  console.log('integrity:', reconciliation.approvalIntegrity, '| expected audit events:', expectedAudit);
  console.log('Dev DB before:', JSON.stringify(before));
  console.log('Dev DB after :', JSON.stringify(after));
  console.log('committed writes: 0 |', zeroWrites ? 'DEV_DB_ZERO_WRITES_CONFIRMED' : 'DRIFT_DETECTED');
  console.log('output (gitignored):', OUT);
}

if (process.argv.includes('--dry-run')) main();
else console.log('Samsung V1 conservative governed import preview. Pass --dry-run.');
