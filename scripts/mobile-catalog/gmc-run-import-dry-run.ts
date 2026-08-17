// GMC — Samsung V1 import DRY RUN (read-only, ZERO writes). Reads the unified V1 catalog, verifies approval/evidence-
// lock integrity by EXACT matching (not counts), builds a per-device import contract for the READY devices, and
// simulates insert/update/skip against the existing mobile_device_profiles (opened read-only) — computing idempotency,
// stale-fingerprint and collision without touching the Dev DB. Emits a human-approval pack with human_import_approved=
// false. NOTHING is imported. (Note: the boundary-compliant real import path is the governed mk_ claim/provenance
// pipeline, which is out of scope this phase — so this stays a contract + simulation only.)
//   node scripts/run-tsx.mjs scripts/mobile-catalog/gmc-run-import-dry-run.ts --dry-run

import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import crypto from 'node:crypto';
import { checkApprovalLockIntegrity, type ApprovalRow, type LockRow, type EvidenceRow } from './gmc-approval-lock.js';
import { buildImportContract, simulateImport, type ApprovedField } from './gmc-import-contract.js';

const V1 = 'data/mobile-catalog-research/samsung-unified-v1';
const OUT = 'data/mobile-catalog-research/samsung-import-dry-run-v1';
// Read-only SNAPSHOT of the existing target profiles (device_model_id + row fingerprint), exported once outside this
// pipeline via a throwaway command. This runner NEVER opens the Dev DB and holds no sqlite driver handle — it cannot
// write by construction (the safety guard forbids any sqlite driver token in every mobile-catalog file). The snapshot
// is the sole picture of the target's current state used for the insert/update/skip simulation.
const SNAPSHOT = 'data/mobile-catalog-research/target-profile-snapshot.json';
const sha = (s: string) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
const csv = (rows: (string | number | boolean | null)[][]) => rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\n') + '\n';

function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = []; let row: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; } else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else if (c !== '\r') cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  const data = rows.filter((r) => r.length > 1 || (r.length === 1 && r[0] !== '')); if (!data.length) return [];
  const head = data[0]; return data.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}
const read = (name: string) => existsSync(`${V1}/${name}`) ? parseCsv(readFileSync(`${V1}/${name}`, 'utf8')) : [];

function dryRun(): void {
  const devices = read('samsung_devices.csv');
  const approvals = read('samsung_approvals.csv');
  const evidence = read('samsung_evidence.csv');
  const locks = read('samsung_evidence_locks.csv');

  // ── Issue 2: exact approval/lock/evidence integrity (not counts) ──
  const aRows: ApprovalRow[] = approvals.map((a) => ({ approvalId: a.approvalId, deviceId: a.deviceId, fieldKey: a.fieldKey, evidenceHash: a.evidenceHash, fieldValueHash: a.fieldValueHash, productionDbApproved: a.productionDbApproved }));
  const lRows: LockRow[] = locks.map((l) => ({ approvalId: l.approvalId, deviceId: l.deviceId, fieldKey: l.fieldKey, evidenceHash: l.evidenceHash }));
  const eRows: EvidenceRow[] = evidence.map((e) => ({ evidenceId: e.evidenceId, deviceId: e.deviceId, fieldKey: e.fieldKey, evidenceHash: e.evidenceHash, fieldValueHash: e.fieldValueHash }));
  const integrity = checkApprovalLockIntegrity(aRows, lRows, eRows);
  const integrityCsv: (string | number | boolean | null)[][] = [['approvalId', 'deviceId', 'fieldKey', 'reason']];
  for (const v of integrity.violations) integrityCsv.push([v.approvalId, v.deviceId, v.fieldKey, v.reason]);

  // existing target profiles from the read-only snapshot fixture (NO Dev DB handle is ever opened here).
  const snap = JSON.parse(readFileSync(SNAPSHOT, 'utf8')) as { deviceModelIds: string[]; fingerprintByModelId: Record<string, string> };
  const existingIds = new Set<string>(snap.deviceModelIds.map(String));
  const existing = { deviceModelIds: existingIds, fingerprintByModelId: new Map<string, string>(Object.entries(snap.fingerprintByModelId ?? {})) };

  const approvedByDevice = new Map<string, ApprovedField[]>();
  for (const a of approvals) { const arr = approvedByDevice.get(a.deviceId) ?? []; arr.push({ fieldKey: a.fieldKey, normalizedValue: a.normalizedValue, unit: a.unit, fieldValueHash: a.fieldValueHash }); approvedByDevice.set(a.deviceId, arr); }
  const sourceDatasetFingerprint = sha(JSON.stringify(approvals.map((a) => a.approvalId).sort()));

  const contractCsv: (string | number | boolean | null)[][] = [['sourceDeviceId', 'commercialModel', 'family', 'network', 'region', 'targetDeviceModelId', 'approvedFieldCount', 'mappedColumns', 'rawSpecFields', 'excludedFields', 'idempotencyKey', 'deviceFingerprint']];
  const deviceCsv: (string | number | boolean | null)[][] = [['sourceDeviceId', 'commercialModel', 'targetDeviceModelId', 'action', 'idempotent', 'staleFingerprint', 'collision', 'reason']];
  const fieldCsv: (string | number | boolean | null)[][] = [['sourceDeviceId', 'fieldKey', 'target', 'value']];
  const skipCsv: (string | number | boolean | null)[][] = [['sourceDeviceId', 'reason']];
  const mutCsv: (string | number | boolean | null)[][] = [['targetDeviceModelId', 'table', 'action', 'columns']];
  const conflictCsv: (string | number | boolean | null)[][] = [['sourceDeviceId', 'fieldKey', 'type', 'detail']];
  const humanPack: Record<string, unknown>[] = [];
  const counts = { insert: 0, update: 0, skip_idempotent: 0, blocked: 0 };

  const ready = devices.filter((d) => d.readiness === 'READY_FOR_IMPORT_PREVIEW');
  for (const d of ready) {
    const approved = approvedByDevice.get(d.deviceId) ?? [];
    const contract = buildImportContract({ sourceDeviceId: d.deviceId, brand: d.brand, commercialModel: d.commercialModel, family: d.family, network: d.network, region: d.region }, approved, sourceDatasetFingerprint);
    const sim = simulateImport(contract, existing);
    counts[sim.action] = (counts[sim.action] || 0) + 1;
    contractCsv.push([contract.sourceDeviceId, contract.commercialModel, contract.family, contract.network, contract.region, contract.targetDeviceModelId, contract.approvedFieldCount, contract.mappedColumns.length, contract.rawSpecFields.length, contract.excludedFields.join(';'), contract.idempotencyKey.slice(0, 16), contract.deviceFingerprint.slice(0, 16)]);
    deviceCsv.push([contract.sourceDeviceId, contract.commercialModel, contract.targetDeviceModelId, sim.action, sim.idempotent, sim.staleFingerprint, sim.collision, sim.reason]);
    for (const m of contract.mappedColumns) fieldCsv.push([contract.sourceDeviceId, m.fieldKey, 'mobile_device_profiles.' + m.column, m.value]);
    for (const r of contract.rawSpecFields) fieldCsv.push([contract.sourceDeviceId, r.fieldKey, 'mobile_device_profiles.raw_specs_json', r.value]);
    if (sim.action === 'insert' || sim.action === 'update') mutCsv.push([contract.targetDeviceModelId, 'mobile_device_profiles', sim.action, contract.mappedColumns.map((m) => m.column).join('|')]);
    if (sim.action === 'skip_idempotent' || sim.action === 'blocked') skipCsv.push([contract.sourceDeviceId, sim.reason]);
    for (const fc of contract.fieldConflicts) conflictCsv.push([contract.sourceDeviceId, fc.fieldKey, 'field_value_conflict', `${fc.hashCount} distinct hashes: ${fc.values.join(' || ')}`]);
    humanPack.push({ sourceDeviceId: d.deviceId, identity: `${d.commercialModel} (${d.family}, ${d.network}, ${d.region})`, approvedFieldCount: contract.approvedFieldCount, fieldsToImport: [...contract.mappedColumns.map((m) => m.column), ...contract.rawSpecFields.map((r) => 'raw:' + r.fieldKey)], excludedFields: contract.excludedFields, fieldConflicts: contract.fieldConflicts, existingTargetMatch: sim.collision, expectedAction: sim.action, blockers: contract.blockers, risk: sim.action === 'insert' ? 'low_new_record' : sim.action === 'update' ? 'medium_overwrite' : 'none', human_import_approved: false });
  }

  const reconciliation = { readyDevices: ready.length, contractsBuilt: contractCsv.length - 1, approvalLockIntegrity: integrity.ok ? 'OK' : 'BLOCKED_APPROVAL_LOCK_INTEGRITY', integrityMatched: integrity.matched, integrityViolations: integrity.violations.length, fieldValueConflicts: conflictCsv.length - 1, actions: counts, existingProfiles: existingIds.size, committedWrites: 0, targetTable: 'mobile_device_profiles', importPathNote: 'governed mk_ claim/provenance pipeline (out of scope this phase) — contract + simulation only' };

  mkdirSync(OUT, { recursive: true });
  const files: Record<string, string> = {
    'samsung_import_contract.csv': csv(contractCsv), 'samsung_device_import_preview.csv': csv(deviceCsv), 'samsung_field_import_preview.csv': csv(fieldCsv), 'samsung_import_conflicts.csv': csv(conflictCsv), 'samsung_approval_lock_integrity.csv': csv(integrityCsv), 'samsung_expected_mutations.csv': csv(mutCsv), 'samsung_import_skips.csv': csv(skipCsv),
    'samsung_reconciliation_preview.json': JSON.stringify(reconciliation, null, 2) + '\n',
    'samsung_import_manifest.json': JSON.stringify({ base: 'samsung-unified-v1', sourceDatasetFingerprint, readyDevices: ready.length, actions: counts, integrity: integrity.ok ? 'OK' : 'BLOCKED', humanApprovalRequired: true }, null, 2) + '\n',
    'samsung_human_approval_pack.json': JSON.stringify({ human_import_approved_default: false, devices: humanPack }, null, 2) + '\n',
  };
  for (const [n, c] of Object.entries(files)) writeFileSync(`${OUT}/${n}`, c);

  console.log('\n=== SAMSUNG V1 IMPORT DRY RUN ===');
  console.log('ready devices:', ready.length, '| contracts:', contractCsv.length - 1);
  console.log('approval-lock integrity:', integrity.ok ? 'OK' : 'BLOCKED_APPROVAL_LOCK_INTEGRITY', '| matched:', integrity.matched, '| violations:', integrity.violations.length);
  console.log('simulated actions:', JSON.stringify(counts), '| committed writes: 0');
  console.log('output (gitignored):', OUT);
}

if (process.argv.includes('--dry-run')) dryRun();
else console.log('Samsung V1 import dry run. Pass --dry-run.');
