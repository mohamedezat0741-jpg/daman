// GMC — Samsung V1 import contract + dry-run tests (fixtures only; no network, no browser, no Dev DB). Proves the
// hardened two-level identity conflict detection (reachable fold/flip, family and 4G/5G branches; legitimate variants
// stay separate; no last-write-wins), the EXACT approval/lock/evidence integrity (not counts), the import contract
// (approved-only mapping, never-import exclusions, canonical duplicate collapse vs preserved genuine conflicts,
// deterministic fingerprint + idempotency), and the insert/update/skip/blocked simulation against a snapshot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  type UnifiedDevice, commercialIdentityKey, identityGroupKey, recordKey, detectIdentityConflicts, dedupeDevices,
  classifyReadiness, importPreviewEligible,
} from '../gmc-consolidate.js';
import { checkApprovalLockIntegrity, type ApprovalRow, type LockRow, type EvidenceRow } from '../gmc-approval-lock.js';
import {
  canonicalValue, buildImportContract, simulateImport, targetDeviceModelId, NEVER_IMPORT_FIELDS, type ApprovedField,
} from '../gmc-import-contract.js';

// ── fixtures ──
const dev = (o: Partial<UnifiedDevice> = {}): UnifiedDevice => ({ brand: 'Samsung', commercialModel: 'Galaxy A56 5G', series: 'A', foldType: 'none', family: 'SM-A566B', network: '5G', region: 'Egypt', deviceId: 'dev_a56', specCount: 22, approvedCount: 18, reviewCount: 6, missingCount: 2, conflictCount: 0, hasEvidence: true, allApprovalsLocked: true, identityConfirmed: true, sourceWave: 'w', ...o });
const af = (fieldKey: string, normalizedValue: string, unit = '', fieldValueHash = normalizedValue + '|' + unit): ApprovedField => ({ fieldKey, normalizedValue, unit, fieldValueHash });

// ════════ A. Identity conflict hardening ════════
test('A1 same commercial identity + different family (same network+region) => family_disagreement conflict', () => {
  const a = dev({ deviceId: 'a', family: 'SM-A566B' });
  const b = dev({ deviceId: 'b', family: 'SM-A567X' });
  const c = detectIdentityConflicts([a, b]);
  assert.equal(c.filter((x) => x.type === 'family_disagreement').length, 1);
});
test('A2 same commercial identity + 4G/5G network disagreement (same family stem) => network_generation_collision', () => {
  const a = dev({ deviceId: 'a', network: '5G', family: 'SM-A566B' });
  const b = dev({ deviceId: 'b', network: '4G', family: 'SM-A566B' });
  const c = detectIdentityConflicts([a, b]);
  assert.equal(c.filter((x) => x.type === 'network_generation_collision').length, 1);
});
test('A3 Fold/Flip disagreement under one commercial identity => fold_flip_disagreement (reachable: fold_type excluded from grouping)', () => {
  const a = dev({ deviceId: 'a', commercialModel: 'Galaxy Z Test', series: 'Z', foldType: 'fold', family: 'SM-F900' });
  const b = dev({ deviceId: 'b', commercialModel: 'Galaxy Z Test', series: 'Z', foldType: 'flip', family: 'SM-F900' });
  // same commercial identity key, different fold_type (so DIFFERENT identityGroupKey — proving detection must not key on it)
  assert.equal(commercialIdentityKey(a), commercialIdentityKey(b));
  assert.notEqual(identityGroupKey(a), identityGroupKey(b));
  const c = detectIdentityConflicts([a, b]);
  assert.equal(c.filter((x) => x.type === 'fold_flip_disagreement').length, 1);
});
test('A4 legitimate regional variants (only region differs) => NO conflict, and remain SEPARATE records', () => {
  const eg = dev({ deviceId: 'eg', region: 'Egypt' });
  const lv = dev({ deviceId: 'lv', region: 'Levant' });
  assert.equal(detectIdentityConflicts([eg, lv]).length, 0);
  assert.notEqual(recordKey(eg), recordKey(lv));
  const { unique, duplicates } = dedupeDevices([eg, lv]);
  assert.equal(unique.length, 2); assert.equal(duplicates.length, 0);
});
test('A5 recordKey does not collapse valid variants (region / network / family each distinct)', () => {
  const baseD = dev();
  assert.notEqual(recordKey(baseD), recordKey(dev({ region: 'Levant' })));
  assert.notEqual(recordKey(baseD), recordKey(dev({ network: '4G', family: 'SM-A566B' })));
  assert.notEqual(recordKey(baseD), recordKey(dev({ family: 'SM-A999Z' })));
});
test('A6 no last-write-wins: an identical-recordKey duplicate keeps the FIRST occurrence, never overwrites', () => {
  const first = dev({ deviceId: 'first', approvedCount: 18 });
  const second = dev({ deviceId: 'second', approvedCount: 99 });   // same recordKey, different payload
  const { unique, duplicates } = dedupeDevices([first, second]);
  assert.equal(unique.length, 1);
  assert.equal(unique[0].deviceId, 'first');        // first kept
  assert.equal(unique[0].approvedCount, 18);        // never overwritten by the later record
  assert.equal(duplicates[0].deviceId, 'second');   // the later one is recorded as a duplicate, not merged
});

// ════════ B. Approval / lock / evidence integrity (EXACT, not counts) ════════
const AP = (o: Partial<ApprovalRow> = {}): ApprovalRow => ({ approvalId: 'ap1', deviceId: 'd1', fieldKey: 'battery_mah', evidenceHash: 'eh1', fieldValueHash: 'fv1', productionDbApproved: 'false', ...o });
const LK = (o: Partial<LockRow> = {}): LockRow => ({ approvalId: 'ap1', deviceId: 'd1', fieldKey: 'battery_mah', evidenceHash: 'eh1', ...o });
const EV = (o: Partial<EvidenceRow> = {}): EvidenceRow => ({ evidenceId: 'ev1', deviceId: 'd1', fieldKey: 'battery_mah', evidenceHash: 'eh1', fieldValueHash: 'fv1', ...o });

test('B1 a fully-consistent approval/lock/evidence triple passes (matched=1, no violations)', () => {
  const r = checkApprovalLockIntegrity([AP()], [LK()], [EV()]);
  assert.ok(r.ok); assert.equal(r.matched, 1); assert.equal(r.violations.length, 0);
});
test('B2 approval without a matching lock => approval_without_matching_lock', () => {
  const r = checkApprovalLockIntegrity([AP()], [], [EV()]);
  assert.ok(!r.ok); assert.ok(r.violations.some((v) => v.reason === 'approval_without_matching_lock'));
});
test('B3 orphan lock (no owning approval) => orphan_lock', () => {
  const r = checkApprovalLockIntegrity([AP()], [LK(), LK({ approvalId: 'apX' })], [EV()]);
  assert.ok(!r.ok); assert.ok(r.violations.some((v) => v.reason === 'orphan_lock'));
});
test('B4 duplicate approvalId => duplicate_approval', () => {
  const r = checkApprovalLockIntegrity([AP(), AP()], [LK()], [EV()]);
  assert.ok(!r.ok); assert.ok(r.violations.some((v) => v.reason === 'duplicate_approval'));
});
test('B5 evidence row present but evidenceHash mismatch => evidence_hash_mismatch', () => {
  const r = checkApprovalLockIntegrity([AP()], [LK()], [EV({ evidenceHash: 'ehX' })]);
  assert.ok(!r.ok); assert.ok(r.violations.some((v) => v.reason === 'evidence_hash_mismatch'));
});
test('B6 evidenceHash matches but fieldValueHash mismatch => field_value_hash_mismatch', () => {
  const r = checkApprovalLockIntegrity([AP()], [LK()], [EV({ fieldValueHash: 'fvX' })]);
  assert.ok(!r.ok); assert.ok(r.violations.some((v) => v.reason === 'field_value_hash_mismatch'));
});
test('B7 lock with the wrong deviceId does not match => approval_without_matching_lock', () => {
  const r = checkApprovalLockIntegrity([AP()], [LK({ deviceId: 'd2' })], [EV()]);
  assert.ok(!r.ok); assert.ok(r.violations.some((v) => v.reason === 'approval_without_matching_lock'));
});
test('B8 lock with the wrong fieldKey does not match => approval_without_matching_lock', () => {
  const r = checkApprovalLockIntegrity([AP()], [LK({ fieldKey: 'weight_g' })], [EV()]);
  assert.ok(!r.ok); assert.ok(r.violations.some((v) => v.reason === 'approval_without_matching_lock'));
});
test('B9 production_db_approved != false => production_db_approved_not_false (never trusts count equality)', () => {
  const r = checkApprovalLockIntegrity([AP({ productionDbApproved: 'true' })], [LK()], [EV()]);
  assert.ok(!r.ok); assert.ok(r.violations.some((v) => v.reason === 'production_db_approved_not_false'));
});

// ════════ C. Import contract ════════
const SDF = 'source-dataset-fp';
const buildFor = (approved: ApprovedField[]) => buildImportContract({ sourceDeviceId: 'd1', brand: 'Samsung', commercialModel: 'Galaxy A56 5G', family: 'SM-A566B', network: '5G', region: 'Egypt' }, approved, SDF);

test('C1 only approved mappable fields become columns; raw-spec fields go to raw_specs; unknown excluded', () => {
  const c = buildFor([af('battery_mah', '5000', 'mAh'), af('weight_g', '198', 'g'), af('mystery_field', 'x')]);
  assert.ok(c.mappedColumns.some((m) => m.column === 'battery_capacity'));
  assert.ok(c.rawSpecFields.some((r) => r.fieldKey === 'weight_g'));
  assert.ok(c.excludedFields.includes('mystery_field'));
});
test('C2 never-import fields (chipset, charging, rear camera array, runtime/update policy) are ALL excluded', () => {
  const c = buildFor([af('chipset', 'Exynos'), af('device_maximum_charging_wattage', '25'), af('charging_wattage_candidate', '25'), af('rear_camera_array', '[50,12,5]'), af('update_policy', '4y'), af('battery_mah', '5000', 'mAh')]);
  for (const f of NEVER_IMPORT_FIELDS) assert.ok(c.excludedFields.includes(f), `excluded: ${f}`);
  assert.ok(!c.mappedColumns.some((m) => ['chipset', 'update_policy'].includes(m.fieldKey)));
  assert.ok(!c.rawSpecFields.some((r) => NEVER_IMPORT_FIELDS.includes(r.fieldKey)));
});
test('C3 exact semantic duplicates collapse to a single write', () => {
  const c = buildFor([af('battery_mah', '5000', 'mAh'), af('battery_mah', '5000', 'mAh')]);
  assert.equal(c.mappedColumns.filter((m) => m.column === 'battery_capacity').length, 1);
  assert.equal(c.fieldConflicts.length, 0);
});
test('C4 bidi / unit-slot equivalent values collapse (no false conflict)', () => {
  // one wave: value "5000" + unit "mAh"; another wave: value "‎5000 mAh‎" + empty unit -> same canonical value
  const c = buildFor([af('battery_mah', '5000', 'mAh'), af('battery_mah', '‎5000 mAh‎', '', 'other-hash')]);
  assert.equal(c.fieldConflicts.length, 0);
  assert.equal(c.mappedColumns.filter((m) => m.column === 'battery_capacity').length, 1);
  assert.equal(c.mappedColumns.find((m) => m.column === 'battery_capacity')!.value, '5000 mAh');   // clean value written
});
test('C5 genuinely different values create a preserved field conflict and are EXCLUDED (no last-write-wins)', () => {
  const c = buildFor([af('battery_mah', '5000', 'mAh'), af('battery_mah', '4500', 'mAh', 'h2')]);
  assert.equal(c.fieldConflicts.length, 1);
  assert.equal(c.fieldConflicts[0].fieldKey, 'battery_mah');
  assert.ok(!c.mappedColumns.some((m) => m.column === 'battery_capacity'));   // not written
  assert.ok(c.excludedFields.includes('battery_mah'));
});
test('C6 device fingerprint is deterministic and order-independent; idempotency key depends on target + dataset fp', () => {
  const c1 = buildFor([af('battery_mah', '5000', 'mAh'), af('ram_gb', '8', 'GB')]);
  const c2 = buildFor([af('ram_gb', '8', 'GB'), af('battery_mah', '5000', 'mAh')]);   // shuffled
  assert.equal(c1.deviceFingerprint, c2.deviceFingerprint);
  assert.equal(c1.idempotencyKey, c2.idempotencyKey);
  const cOther = buildImportContract({ sourceDeviceId: 'd1', brand: 'Samsung', commercialModel: 'Galaxy A56 5G', family: 'SM-A566B', network: '5G', region: 'Egypt' }, [af('battery_mah', '5000', 'mAh'), af('ram_gb', '8', 'GB')], 'DIFFERENT-dataset-fp');
  assert.notEqual(c1.idempotencyKey, cOther.idempotencyKey);   // different source dataset fp -> different idempotency
  assert.equal(targetDeviceModelId('Samsung', 'SM-A566B'), 'samsung-sm-a566b');
});
test('C7 canonicalValue strips bidi + normalizes whitespace + folds unit slot', () => {
  assert.equal(canonicalValue('‎12.0 MP‎', ''), canonicalValue('12.0', 'MP'));
  assert.equal(canonicalValue('12.0', 'MP'), '12.0 MP');
});

// ════════ D. Dry-run simulation ════════
const contractA56 = buildFor([af('battery_mah', '5000', 'mAh')]);
test('D1 target absent from snapshot => insert', () => {
  const s = simulateImport(contractA56, { deviceModelIds: new Set(), fingerprintByModelId: new Map() });
  assert.equal(s.action, 'insert'); assert.equal(s.collision, false);
});
test('D2 target present with the SAME fingerprint => skip_idempotent', () => {
  const s = simulateImport(contractA56, { deviceModelIds: new Set([contractA56.targetDeviceModelId]), fingerprintByModelId: new Map([[contractA56.targetDeviceModelId, contractA56.deviceFingerprint]]) });
  assert.equal(s.action, 'skip_idempotent'); assert.ok(s.idempotent); assert.ok(s.collision);
});
test('D3 target present with a DIFFERENT fingerprint => update + staleFingerprint', () => {
  const s = simulateImport(contractA56, { deviceModelIds: new Set([contractA56.targetDeviceModelId]), fingerprintByModelId: new Map([[contractA56.targetDeviceModelId, 'stale-fp']]) });
  assert.equal(s.action, 'update'); assert.ok(s.staleFingerprint); assert.ok(s.collision);
});
test('D4 a contract with no importable field is BLOCKED (never imported)', () => {
  const blocked = buildFor([af('chipset', 'Exynos')]);   // only a never-import field -> no importable field
  assert.deepEqual(blocked.blockers, ['no_importable_field']);
  const s = simulateImport(blocked, { deviceModelIds: new Set(), fingerprintByModelId: new Map() });
  assert.equal(s.action, 'blocked');
});
test('D5 simulation is pure: it never mutates the snapshot (no committed writes possible)', () => {
  const ids = new Set([contractA56.targetDeviceModelId]); const fps = new Map([[contractA56.targetDeviceModelId, 'x']]);
  const beforeIds = ids.size, beforeFps = fps.size;
  simulateImport(contractA56, { deviceModelIds: ids, fingerprintByModelId: fps });
  assert.equal(ids.size, beforeIds); assert.equal(fps.size, beforeFps);   // snapshot untouched
});

// ════════ E. Import exclusions ════════
test('E1 an identity-only device (S24 Ultra: identity confirmed, zero specs) => IDENTITY_ONLY, not import-eligible', () => {
  const s24u = dev({ commercialModel: 'Galaxy S24 Ultra', series: 'S', family: 'SM-S928B', specCount: 0, approvedCount: 0, hasEvidence: false });
  assert.equal(classifyReadiness(s24u), 'IDENTITY_ONLY');
  assert.equal(importPreviewEligible(s24u).eligible, false);
});
test('E2 a documented gap (unconfirmed identity) => DOCUMENTED_GAP, not import-eligible', () => {
  const gap = dev({ identityConfirmed: false });
  assert.equal(classifyReadiness(gap), 'DOCUMENTED_GAP');
  assert.equal(importPreviewEligible(gap).eligible, false);
});
test('E3 a conflicted device => BLOCKED_CONFLICT (preserved, never imported)', () => {
  assert.equal(classifyReadiness(dev({ conflictCount: 1 })), 'BLOCKED_CONFLICT');
});
test('E4 a fully approved + evidence-locked device with no conflict => READY_FOR_IMPORT_PREVIEW', () => {
  assert.equal(classifyReadiness(dev()), 'READY_FOR_IMPORT_PREVIEW');
  assert.equal(importPreviewEligible(dev()).eligible, true);
});
