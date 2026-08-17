// Samsung V1 GOVERNED import surface (Global Mobile Catalog) — SECURITY-HARDENED. Preview -> explicit-apply.
// Trust boundary: the caller supplies only RAW evidence (approvals/evidence-locks/evidence rows) and a content-bound
// human-approval manifest. The service itself:
//   * resolves the canonical device_model_id against the REAL registry (never a slug);
//   * verifies approval/lock/evidence integrity INTERNALLY by exact matching (no trusted boolean);
//   * computes the dataset fingerprint, per-device fingerprint and idempotency key INTERNALLY (no trusted values);
//   * for existing profiles produces a per-column diff and refuses any unapproved overwrite or any value removal;
//   * authorizes the apply actor against the REAL users table (exists + active) and the permission registry;
//   * binds every human approval to the exact reviewed content and rejects any drift.
// preview is READ-ONLY. apply is the ONLY writer (one all-or-nothing transaction) and is NOT invoked in the dry run.
// No products/stock/price/POS, no claims/provenance/embeddings, no network, no IPC.

import crypto from 'node:crypto';
import { MobileKnowledgeRepository, type SqliteHandle } from './mobile-knowledge.repository.js';
import { MobileKnowledgeAuditTrail } from './mobile-knowledge-knowledge-audit.js';
import { normalizeName } from './mobile-knowledge-normalize.js';
import { AuthorizationService } from '../../auth/authorization-service.js';
import type { AuthorizationContext } from '../../auth/authorization-context.js';

const sha = (s: string): string => crypto.createHash('sha256').update(String(s ?? ''), 'utf8').digest('hex');
const stripBidi = (s: string): string => String(s ?? '').replace(/[‎‏‪-‮⁦-⁩]/g, '').replace(/\s+/g, ' ').trim();
const isEmpty = (v: string | null | undefined): boolean => v == null || stripBidi(v) === '';

export const IMPORT_APPLY_MODULE = 'mobile_knowledge';
export const IMPORT_APPLY_ACTION = 'import_apply';

// a governed DB column + its value. `sourceFieldKeys` names the research field(s) backing it (one for a mapped column,
// many for raw_specs_json) — used by the conservative projection to move dropped columns' fields into `excludedFields`.
export interface GovernedColumn { column: string; value: string | null; sourceFieldKeys?: string[] }
export interface ApprovalRecord { approvalId: string; sourceDeviceId: string; fieldKey: string; evidenceHash: string; fieldValueHash: string; productionDbApproved: string }
export interface EvidenceLockRecord { approvalId: string; sourceDeviceId: string; fieldKey: string; evidenceHash: string }
export interface EvidenceRecord { evidenceId: string; sourceDeviceId: string; fieldKey: string; evidenceHash: string; fieldValueHash: string }

export interface SamsungDeviceImportSpec {
  sourceDeviceId: string; brand: string; commercialModel: string; familyLabel: string; modelFamilyCode: string;
  network: string; region: string; releaseYear: number | null;
  governedColumns: GovernedColumn[]; excludedFields: string[]; approvedFieldKeys: string[];
}
export interface SamsungImportInput {
  devices: SamsungDeviceImportSpec[]; approvals: ApprovalRecord[]; evidenceLocks: EvidenceLockRecord[]; evidenceRows: EvidenceRecord[];
}
export interface HumanApprovalManifestEntry {
  sourceDeviceId: string; reviewedDatasetFingerprint: string; reviewedDeviceFingerprint: string; reviewedTargetFingerprint: string;
  reviewedTargetModelId: string | null; reviewedExpectedAction: string; reviewedFieldKeys: string[]; reviewedEvidenceHashes: string[];
  human_identity_approved: boolean; human_fields_approved: boolean; human_import_approved: boolean;
  human_overwrite_approvals: Record<string, boolean>; approvedByActorId: string; approvedAtIso: string;
}

// A machine-generated ELIGIBILITY candidate — NOT a human approval. `candidate_*_eligible` states that the device is
// technically eligible for human review; the actual `human_*_approved` flags stay FALSE and the actor/time are unbound.
// A human decision is NEVER derived from eligibility, research approvals, passing tests, or a successful drill.
export interface ConservativeDecisionCandidate {
  sourceDeviceId: string; commercialModel: string; reviewedDatasetFingerprint: string; reviewedDeviceFingerprint: string;
  reviewedTargetFingerprint: string; reviewedTargetModelId: string | null; reviewedExpectedAction: string;
  reviewedFieldKeys: string[]; reviewedEvidenceHashes: string[];
  candidate_identity_eligible: boolean; candidate_fields_eligible: boolean; candidate_import_eligible: boolean;
  overwrite_candidates: Record<string, boolean>;
  human_identity_approved: false; human_fields_approved: false; human_import_approved: false;
  human_overwrite_approvals: Record<string, false>; approvedByActorId: null; approvedAtIso: null;
}

// An EXPLICIT human decision — the only thing that can turn a candidate into an applicable manifest. There is no default;
// every flag must be supplied by the human. Missing per-device input => that device is not approved.
export interface HumanDecisionInput {
  actorUserId: string; approvedAtIso: string;
  perDevice: Record<string, { identity: boolean; fields: boolean; import: boolean; overwrite?: Record<string, boolean> }>;
}

export type ResolutionClass = 'MATCH_EXISTING_DEVICE_MODEL' | 'CREATE_DEVICE_MODEL_REQUIRED' | 'AMBIGUOUS_TARGET_MATCH' | 'BLOCKED_IDENTITY_COLLISION';
export type ImportAction = 'insert_profile' | 'update_profile' | 'create_model+insert_profile' | 'skip_idempotent' | 'blocked';
export type DiffAction = 'unchanged' | 'fill_empty' | 'overwrite_existing' | 'remove_value';
export interface FieldDiff { column: string; currentValue: string | null; proposedValue: string | null; diffAction: DiffAction; requiresOverwriteApproval: boolean }

export interface DevicePreview {
  sourceDeviceId: string; commercialModel: string; normalizedBrand: string; normalizedModel: string;
  brandId: string | null; targetModelId: string | null; familyId: string | null; needsFamilyCreate: boolean;
  needsModelCreate: boolean; hasExistingProfile: boolean; resolution: ResolutionClass; action: ImportAction;
  matchMethod: string; matchConfidence: number; columnCount: number; excludedFields: string[];
  approvedFieldKeys: string[]; evidenceHashes: string[];
  approvalIntegrityOk: boolean; approvalIntegrityViolations: string[]; fieldDiffs: FieldDiff[]; overwriteFieldsRequiringApproval: string[];
  deviceFingerprint: string; idempotencyKey: string; blockers: string[];
}
export interface PreviewResult {
  devices: DevicePreview[]; computedDatasetFingerprint: string; targetFingerprint: string;
  summary: { total: number; createModelInsertProfile: number; insertProfile: number; updateProfile: number; skipIdempotent: number; blocked: number; parentFamilyCreates: number; overwriteApprovalsRequired: number };
  committedWrites: 0;
}

// deterministic fingerprint over a governed column set (order-independent).
export function computeColumnFingerprint(cols: ReadonlyArray<GovernedColumn>): string {
  return sha(cols.map((c) => `${c.column}=${c.value ?? ''}`).sort().join('|'));
}

// Build machine ELIGIBILITY candidates from a preview (pure). NEVER an approval: human_* stay false, actor/time unbound,
// overwrite candidates all false. A runner may emit this for human review; it can never be applied as-is.
export function buildConservativeCandidates(preview: PreviewResult): ConservativeDecisionCandidate[] {
  return preview.devices.map((dp) => ({
    sourceDeviceId: dp.sourceDeviceId, commercialModel: dp.commercialModel, reviewedDatasetFingerprint: preview.computedDatasetFingerprint,
    reviewedDeviceFingerprint: dp.deviceFingerprint, reviewedTargetFingerprint: preview.targetFingerprint, reviewedTargetModelId: dp.targetModelId,
    reviewedExpectedAction: dp.action, reviewedFieldKeys: dp.approvedFieldKeys, reviewedEvidenceHashes: dp.evidenceHashes,
    candidate_identity_eligible: dp.action !== 'blocked', candidate_fields_eligible: dp.action !== 'blocked' && dp.columnCount > 0, candidate_import_eligible: dp.action !== 'blocked',
    overwrite_candidates: Object.fromEntries(dp.overwriteFieldsRequiringApproval.map((c) => [c, false])),
    human_identity_approved: false, human_fields_approved: false, human_import_approved: false,
    human_overwrite_approvals: Object.fromEntries(dp.overwriteFieldsRequiringApproval.map((c) => [c, false])), approvedByActorId: null, approvedAtIso: null,
  }));
}

// Bind candidates into an applicable manifest using an EXPLICIT human decision (pure, for future use). No defaults, no
// auto-approval: each flag comes from decision.perDevice; a device without an explicit entry is left unapproved (and will
// be rejected by apply). Requires a non-empty actor id and decision timestamp. Fingerprints are carried from the
// candidate so the manifest stays content-bound; apply still fully re-verifies (active user, permission, drift, policy).
export function bindHumanDecisionCandidate(candidates: readonly ConservativeDecisionCandidate[], decision: HumanDecisionInput): Record<string, HumanApprovalManifestEntry> {
  if (!decision.actorUserId || !String(decision.actorUserId).trim()) throw new Error('bind_requires_actor');
  if (!decision.approvedAtIso || !String(decision.approvedAtIso).trim()) throw new Error('bind_requires_timestamp');
  const out: Record<string, HumanApprovalManifestEntry> = {};
  for (const c of candidates) {
    const d = decision.perDevice[c.sourceDeviceId];
    if (!d) continue;   // no explicit decision -> device omitted (never implicitly approved)
    out[c.sourceDeviceId] = {
      sourceDeviceId: c.sourceDeviceId, reviewedDatasetFingerprint: c.reviewedDatasetFingerprint, reviewedDeviceFingerprint: c.reviewedDeviceFingerprint,
      reviewedTargetFingerprint: c.reviewedTargetFingerprint, reviewedTargetModelId: c.reviewedTargetModelId, reviewedExpectedAction: c.reviewedExpectedAction,
      reviewedFieldKeys: c.reviewedFieldKeys, reviewedEvidenceHashes: c.reviewedEvidenceHashes,
      human_identity_approved: d.identity === true, human_fields_approved: d.fields === true, human_import_approved: d.import === true,
      human_overwrite_approvals: d.overwrite ?? {}, approvedByActorId: decision.actorUserId, approvedAtIso: decision.approvedAtIso,
    };
  }
  return out;
}

// CONSERVATIVE projection (pure). Given a preview, reduce every EXISTING-profile device to ONLY its `fill_empty`
// columns — dropping `overwrite_existing` / `remove_value` / `unchanged` columns and moving their backing research
// fields into `excludedFields` (so integrity stays exact). A device with no `fill_empty` column is REMOVED entirely
// (absent from the apply input). New-model devices pass through unchanged. This is NOT a boolean flip: it changes the
// data sent to apply, so the caller MUST re-preview and rebuild the manifest from the projected input.
export function projectConservativeApplyInput(input: SamsungImportInput, preview: PreviewResult): SamsungImportInput {
  const pvById = new Map(preview.devices.map((d) => [d.sourceDeviceId, d]));
  const kept = new Set<string>();
  const devices: SamsungDeviceImportSpec[] = [];
  for (const spec of input.devices) {
    const pv = pvById.get(spec.sourceDeviceId);
    if (!pv || !pv.hasExistingProfile) { devices.push(spec); kept.add(spec.sourceDeviceId); continue; }   // new model: unchanged
    const fillCols = new Set(pv.fieldDiffs.filter((d) => d.diffAction === 'fill_empty').map((d) => d.column));
    const keptCols = spec.governedColumns.filter((c) => fillCols.has(c.column));
    if (keptCols.length === 0) continue;   // no safe (fill_empty) field -> device is absent from apply
    const droppedFieldKeys = spec.governedColumns.filter((c) => !fillCols.has(c.column)).flatMap((c) => c.sourceFieldKeys ?? []);
    const keptFieldKeys = keptCols.flatMap((c) => c.sourceFieldKeys ?? []);
    devices.push({ ...spec, governedColumns: keptCols, approvedFieldKeys: [...new Set(keptFieldKeys)].sort(), excludedFields: [...new Set([...spec.excludedFields, ...droppedFieldKeys])].sort() });
    kept.add(spec.sourceDeviceId);
  }
  return { devices, approvals: input.approvals.filter((a) => kept.has(a.sourceDeviceId)), evidenceLocks: input.evidenceLocks.filter((l) => kept.has(l.sourceDeviceId)), evidenceRows: input.evidenceRows.filter((e) => kept.has(e.sourceDeviceId)) };
}

interface DeviceCanonical {
  spec: SamsungDeviceImportSpec; resolution: ResolutionClass; brandId: string | null; targetModelId: string | null;
  hasExistingProfile: boolean; matchMethod: string; matchConfidence: number; action: ImportAction; blockers: string[];
  integrityOk: boolean; integrityViolations: string[]; fieldDiffs: FieldDiff[]; deviceFingerprint: string; idempotencyKey: string;
  approvalIds: string[]; evidenceHashes: string[]; fieldValueHashes: string[]; importedFieldKeys: string[];
}

export class SamsungImportService {
  private readonly repo: MobileKnowledgeRepository;
  private readonly audit: MobileKnowledgeAuditTrail | null;
  private readonly authz: AuthorizationService;

  constructor(repo?: MobileKnowledgeRepository, audit?: MobileKnowledgeAuditTrail, authz?: AuthorizationService) {
    this.repo = repo ?? new MobileKnowledgeRepository();
    this.audit = audit ?? null;
    this.authz = authz ?? new AuthorizationService();
  }
  static fromHandle(db: SqliteHandle): SamsungImportService {
    return new SamsungImportService(new MobileKnowledgeRepository(db), new MobileKnowledgeAuditTrail(db), new AuthorizationService());
  }

  private collisionKeys(devices: readonly SamsungDeviceImportSpec[]): Set<string> {
    const seen = new Map<string, number>();
    for (const d of devices) { const k = normalizeName(d.brand) + '|' + normalizeName(d.commercialModel); seen.set(k, (seen.get(k) ?? 0) + 1); }
    return new Set([...seen].filter(([, n]) => n > 1).map(([k]) => k));
  }

  private resolve(spec: SamsungDeviceImportSpec, collisions: ReadonlySet<string>): { resolution: ResolutionClass; brandId: string | null; targetModelId: string | null; hasExistingProfile: boolean; matchMethod: string; matchConfidence: number } {
    const nb = normalizeName(spec.brand); const nm = normalizeName(spec.commercialModel);
    const brandId = this.repo.findBrandIdByNormalized(nb);
    if (collisions.has(nb + '|' + nm)) return { resolution: 'BLOCKED_IDENTITY_COLLISION', brandId, targetModelId: null, hasExistingProfile: false, matchMethod: 'batch_identity_collision', matchConfidence: 0 };
    const count = brandId ? this.repo.countModelsByBrandNormalized(brandId, nm) : 0;
    if (count > 1) return { resolution: 'AMBIGUOUS_TARGET_MATCH', brandId, targetModelId: null, hasExistingProfile: false, matchMethod: 'brand+normalized_model', matchConfidence: 0 };
    if (count === 1) { const targetModelId = this.repo.findModelIdByBrandNormalized(brandId!, nm)!; return { resolution: 'MATCH_EXISTING_DEVICE_MODEL', brandId, targetModelId, hasExistingProfile: this.repo.findProfileIdByModel(targetModelId) != null, matchMethod: 'brand+normalized_model', matchConfidence: 1 }; }
    return { resolution: 'CREATE_DEVICE_MODEL_REQUIRED', brandId, targetModelId: null, hasExistingProfile: false, matchMethod: 'no_registry_match', matchConfidence: 1 };
  }

  // ── Issue 1: internal exact approval/lock/evidence integrity for ONE device (no trusted boolean) ──
  private verifyIntegrity(spec: SamsungDeviceImportSpec, input: SamsungImportInput): { ok: boolean; violations: string[]; approvalIds: string[]; evidenceHashes: string[]; fieldValueHashes: string[] } {
    const dev = spec.sourceDeviceId;
    const approvals = input.approvals.filter((a) => a.sourceDeviceId === dev);
    const locks = input.evidenceLocks.filter((l) => l.sourceDeviceId === dev);
    const evidence = input.evidenceRows.filter((e) => e.sourceDeviceId === dev);
    const violations = new Set<string>();
    const importedFieldKeys = new Set(spec.approvedFieldKeys);
    const excluded = new Set(spec.excludedFields);
    const lockByApproval = new Map<string, EvidenceLockRecord[]>();
    for (const l of locks) { const arr = lockByApproval.get(l.approvalId) ?? []; arr.push(l); lockByApproval.set(l.approvalId, arr); }
    const evByField = new Map<string, EvidenceRecord[]>();
    for (const e of evidence) { const k = e.fieldKey; const arr = evByField.get(k) ?? []; arr.push(e); evByField.set(k, arr); }
    const seen = new Set<string>();
    const approvedFieldsWithLockedEvidence = new Set<string>();
    for (const a of approvals) {
      if (seen.has(a.approvalId)) { violations.add('duplicate_approval'); continue; }
      seen.add(a.approvalId);
      if (String(a.productionDbApproved).toLowerCase() !== 'false') violations.add('production_db_approved_not_false');
      const exact = (lockByApproval.get(a.approvalId) ?? []).filter((l) => l.sourceDeviceId === a.sourceDeviceId && l.fieldKey === a.fieldKey && l.evidenceHash === a.evidenceHash);
      if (exact.length === 0) violations.add('approval_without_matching_lock');
      else if (exact.length > 1) violations.add('multiple_locks_for_approval');
      const evs = evByField.get(a.fieldKey) ?? [];
      const evMatch = evs.find((e) => e.evidenceHash === a.evidenceHash && e.fieldValueHash === a.fieldValueHash);
      if (!evMatch) { if (!evs.length) violations.add('no_evidence_row'); else if (!evs.some((e) => e.evidenceHash === a.evidenceHash)) violations.add('evidence_hash_mismatch'); else violations.add('field_value_hash_mismatch'); }
      // an approval must belong to a field that is imported (mapped) or explicitly excluded — never a stray field.
      if (!importedFieldKeys.has(a.fieldKey) && !excluded.has(a.fieldKey)) violations.add('approval_field_not_imported');
      if (exact.length === 1 && evMatch) approvedFieldsWithLockedEvidence.add(a.fieldKey);
    }
    // orphan lock: a lock for this device whose approvalId is not among this device's approvals.
    const approvalIds = new Set(approvals.map((a) => a.approvalId));
    for (const l of locks) if (!approvalIds.has(l.approvalId)) violations.add('orphan_lock');
    // every IMPORTED field must be backed by an approved, evidence-locked approval (no imported field without approval).
    for (const fk of importedFieldKeys) if (!approvedFieldsWithLockedEvidence.has(fk)) violations.add('imported_field_without_approval');
    return { ok: violations.size === 0, violations: [...violations].sort(), approvalIds: [...approvalIds].sort(), evidenceHashes: [...new Set(approvals.map((a) => a.evidenceHash))].sort(), fieldValueHashes: [...new Set(approvals.map((a) => a.fieldValueHash))].sort() };
  }

  // ── Issue 5: per-column diff vs the existing profile (only for MATCH_EXISTING with a profile) ──
  private fieldDiffs(spec: SamsungDeviceImportSpec, targetModelId: string): FieldDiff[] {
    const existing = this.repo.readGovernedProfile(targetModelId);
    const cur = existing?.values ?? {};
    return spec.governedColumns.map((c) => {
      const currentValue = cur[c.column] ?? null; const proposedValue = c.value;
      let diffAction: DiffAction;
      if (stripBidi(currentValue ?? '') === stripBidi(proposedValue ?? '')) diffAction = 'unchanged';
      else if (isEmpty(currentValue) && !isEmpty(proposedValue)) diffAction = 'fill_empty';
      else if (!isEmpty(currentValue) && isEmpty(proposedValue)) diffAction = 'remove_value';
      else diffAction = 'overwrite_existing';
      return { column: c.column, currentValue, proposedValue, diffAction, requiresOverwriteApproval: diffAction === 'overwrite_existing' };
    });
  }

  private canonical(input: SamsungImportInput): DeviceCanonical[] {
    const collisions = this.collisionKeys(input.devices);
    return input.devices.map((spec) => {
      const r = this.resolve(spec, collisions);
      const integrity = this.verifyIntegrity(spec, input);
      const deviceFingerprint = computeColumnFingerprint(spec.governedColumns);
      const fieldDiffs = r.resolution === 'MATCH_EXISTING_DEVICE_MODEL' && r.hasExistingProfile && r.targetModelId ? this.fieldDiffs(spec, r.targetModelId) : [];
      const blockers: string[] = [];
      if (spec.governedColumns.length === 0) blockers.push('no_governed_column');
      if (!integrity.ok) blockers.push('approval_lock_integrity_failed');
      if (r.resolution === 'BLOCKED_IDENTITY_COLLISION') blockers.push('identity_collision');
      if (r.resolution === 'AMBIGUOUS_TARGET_MATCH') blockers.push('ambiguous_target');
      let action: ImportAction;
      if (blockers.length > 0) action = 'blocked';
      else if (r.resolution === 'CREATE_DEVICE_MODEL_REQUIRED') action = 'create_model+insert_profile';
      else if (!r.hasExistingProfile) action = 'insert_profile';
      else if (fieldDiffs.every((d) => d.diffAction === 'unchanged')) action = 'skip_idempotent';
      else action = 'update_profile';
      const targetIdentity = r.targetModelId ?? ('NEW:' + normalizeName(spec.commercialModel));
      const changedColumns = fieldDiffs.filter((d) => d.diffAction !== 'unchanged').map((d) => d.column).sort();
      const idempotencyKey = sha([targetIdentity, deviceFingerprint, action, changedColumns.join(','), integrity.evidenceHashes.join(',')].join('|'));
      return { spec, resolution: r.resolution, brandId: r.brandId, targetModelId: r.targetModelId, hasExistingProfile: r.hasExistingProfile, matchMethod: r.matchMethod, matchConfidence: r.matchConfidence, action, blockers, integrityOk: integrity.ok, integrityViolations: integrity.violations, fieldDiffs, deviceFingerprint, idempotencyKey, approvalIds: integrity.approvalIds, evidenceHashes: integrity.evidenceHashes, fieldValueHashes: integrity.fieldValueHashes, importedFieldKeys: [...spec.approvedFieldKeys].sort() };
    });
  }

  private currentTargetFingerprint(specs: readonly SamsungDeviceImportSpec[]): string {
    const brandIds = new Set<string>();
    for (const s of specs) { const b = this.repo.findBrandIdByNormalized(normalizeName(s.brand)); if (b) brandIds.add(b); }
    const parts: string[] = [];
    for (const b of [...brandIds].sort()) for (const s of specs) { const nm = normalizeName(s.commercialModel); const mid = this.repo.findModelIdByBrandNormalized(b, nm); if (mid) parts.push(`${b}|${nm}|${mid}|${this.repo.findProfileIdByModel(mid) ? 'P' : '-'}`); }
    return sha([...new Set(parts)].sort().join('||'));
  }

  // ── Issue 2: dataset fingerprint computed INTERNALLY from the canonical, resolved representation ──
  computeSamsungDatasetFingerprint(input: SamsungImportInput, canon?: DeviceCanonical[]): string {
    const rows = (canon ?? this.canonical(input)).map((c) => JSON.stringify([
      c.spec.sourceDeviceId, c.spec.commercialModel, normalizeName(c.spec.brand), normalizeName(c.spec.commercialModel), c.spec.modelFamilyCode, c.spec.network, c.spec.region,
      c.targetModelId ?? ('NEW:' + normalizeName(c.spec.commercialModel)), c.action,
      c.spec.governedColumns.map((g) => `${g.column}=${g.value ?? ''}`).sort(), [...c.spec.excludedFields].sort(),
      c.approvalIds, c.evidenceHashes, c.fieldValueHashes, c.deviceFingerprint, c.idempotencyKey,
    ])).sort();
    return sha(rows.join('\n'));
  }

  previewSamsungImport(input: SamsungImportInput): PreviewResult {
    const canon = this.canonical(input);
    const computedDatasetFingerprint = this.computeSamsungDatasetFingerprint(input, canon);
    const targetFingerprint = this.currentTargetFingerprint(input.devices);
    const familyCreatesSeen = new Set<string>();
    const devices: DevicePreview[] = canon.map((c) => {
      const nfam = normalizeName(c.spec.familyLabel);
      const familyId = c.brandId ? this.repo.findFamilyIdByBrandNormalized(c.brandId, nfam) : null;
      const needsFamilyCreate = c.action !== 'blocked' && c.brandId != null && familyId == null;
      if (needsFamilyCreate) familyCreatesSeen.add((c.brandId ?? '') + '|' + nfam);
      const overwriteFieldsRequiringApproval = c.fieldDiffs.filter((d) => d.requiresOverwriteApproval).map((d) => d.column);
      return {
        sourceDeviceId: c.spec.sourceDeviceId, commercialModel: c.spec.commercialModel, normalizedBrand: normalizeName(c.spec.brand), normalizedModel: normalizeName(c.spec.commercialModel),
        brandId: c.brandId, targetModelId: c.targetModelId, familyId, needsFamilyCreate, needsModelCreate: c.action === 'create_model+insert_profile',
        hasExistingProfile: c.hasExistingProfile, resolution: c.resolution, action: c.action, matchMethod: c.matchMethod, matchConfidence: c.matchConfidence,
        columnCount: c.spec.governedColumns.length, excludedFields: c.spec.excludedFields, approvedFieldKeys: c.importedFieldKeys, evidenceHashes: c.evidenceHashes, approvalIntegrityOk: c.integrityOk, approvalIntegrityViolations: c.integrityViolations,
        fieldDiffs: c.fieldDiffs, overwriteFieldsRequiringApproval, deviceFingerprint: c.deviceFingerprint, idempotencyKey: c.idempotencyKey, blockers: c.blockers,
      };
    });
    const by = (a: ImportAction) => devices.filter((d) => d.action === a).length;
    return {
      devices, computedDatasetFingerprint, targetFingerprint,
      summary: { total: devices.length, createModelInsertProfile: by('create_model+insert_profile'), insertProfile: by('insert_profile'), updateProfile: by('update_profile'), skipIdempotent: by('skip_idempotent'), blocked: by('blocked'), parentFamilyCreates: familyCreatesSeen.size, overwriteApprovalsRequired: devices.reduce((n, d) => n + d.overwriteFieldsRequiringApproval.length, 0) },
      committedWrites: 0,
    };
  }

  private manifestHash(m: HumanApprovalManifestEntry): string {
    return sha(JSON.stringify([m.sourceDeviceId, m.reviewedDatasetFingerprint, m.reviewedDeviceFingerprint, m.reviewedTargetFingerprint, m.reviewedTargetModelId, m.reviewedExpectedAction, [...m.reviewedFieldKeys].sort(), [...m.reviewedEvidenceHashes].sort(), m.human_identity_approved, m.human_fields_approved, m.human_import_approved, Object.entries(m.human_overwrite_approvals).sort(), m.approvedByActorId, m.approvedAtIso]));
  }

  // The ONLY DB-writing method. Fully gated; NOT called during the dry-run phase.
  applySamsungImport(input: {
    data: SamsungImportInput; approve: boolean; actor: AuthorizationContext; expectedDatasetFingerprint: string;
    humanApprovalManifest: Record<string, HumanApprovalManifestEntry>; atIso?: string;
  }): { created: number; updated: number; skipped: number; modelsCreated: number; familiesCreated: number; auditEvents: number; actorUserId: string; idempotencyKeys: string[] } {
    if (input.approve !== true) throw new Error('applySamsungImport requires an explicit approve=true');
    // ── Issue 4: actor authorization against the REAL users table + permission registry ──
    const actor = input.actor;
    if (!actor || !actor.userId || !String(actor.userId).trim()) throw new Error('actor_not_found');
    if (!this.repo.isActiveUser(actor.userId)) throw new Error(this.repo.userExists(actor.userId) ? 'actor_inactive' : 'actor_not_found');
    if (!this.authz.hasPermission(actor, IMPORT_APPLY_MODULE, IMPORT_APPLY_ACTION)) throw new Error('actor_unauthorized');

    const canon = this.canonical(input.data);
    const canonById = new Map(canon.map((c) => [c.spec.sourceDeviceId, c]));
    const targetFingerprint = this.currentTargetFingerprint(input.data.devices);
    // ── Issue 2: recompute the dataset fingerprint internally and compare ──
    if (this.computeSamsungDatasetFingerprint(input.data, canon) !== input.expectedDatasetFingerprint) throw new Error('stale_dataset_fingerprint');

    // ── pre-flight (read-only) gates BEFORE any write ──
    for (const c of canon) {
      const dev = c.spec.sourceDeviceId;
      if (!c.integrityOk) throw new Error(`BLOCKED_APPROVAL_LOCK_INTEGRITY:${dev}`);
      if (c.resolution === 'AMBIGUOUS_TARGET_MATCH' || c.resolution === 'BLOCKED_IDENTITY_COLLISION') throw new Error(`unresolvable_target:${dev}`);
      if (c.spec.governedColumns.length === 0) throw new Error(`no_governed_column:${dev}`);
      const m = input.humanApprovalManifest[dev];
      // ── Issue 3: content-bound manifest — every reviewed field must match the CURRENT preview exactly ──
      if (!m) throw new Error(`human_approval_incomplete:${dev}`);
      // an auto-generated candidate (no bound actor / no decision timestamp) can NEVER be applied — human approval is
      // never derived automatically. It must be explicitly bound by a real active authorized user before apply.
      if (m.approvedByActorId == null || String(m.approvedByActorId).trim() === '' || m.approvedAtIso == null || String(m.approvedAtIso).trim() === '') throw new Error(`human_approval_manifest_unbound:${dev}`);
      if (m.human_import_approved !== true || m.human_identity_approved !== true) throw new Error(`human_approval_incomplete:${dev}`);
      if (m.approvedByActorId !== actor.userId) throw new Error(`actor_manifest_mismatch:${dev}`);
      const changed = c.fieldDiffs.filter((d) => d.diffAction !== 'unchanged');
      const driftReasons = [
        m.reviewedDatasetFingerprint !== input.expectedDatasetFingerprint,
        m.reviewedDeviceFingerprint !== c.deviceFingerprint,
        m.reviewedTargetFingerprint !== targetFingerprint,
        (m.reviewedTargetModelId ?? null) !== (c.targetModelId ?? null),
        m.reviewedExpectedAction !== c.action,
        JSON.stringify([...m.reviewedFieldKeys].sort()) !== JSON.stringify(c.importedFieldKeys),
        JSON.stringify([...m.reviewedEvidenceHashes].sort()) !== JSON.stringify(c.evidenceHashes),
      ];
      if (driftReasons.some(Boolean)) throw new Error(`human_approval_manifest_stale:${dev}`);
      // ── Issue 5: field-level overwrite / removal policy for updates ──
      if (c.action === 'update_profile') {
        if (m.human_fields_approved !== true) throw new Error(`fields_approval_required_for_update:${dev}`);
        for (const d of changed) {
          if (d.diffAction === 'remove_value') throw new Error(`BLOCKED_EXISTING_VALUE_REMOVAL:${dev}:${d.column}`);
          if (d.diffAction === 'overwrite_existing' && m.human_overwrite_approvals[d.column] !== true) throw new Error(`BLOCKED_EXISTING_VALUE_OVERWRITE:${dev}:${d.column}`);
        }
      }
    }

    return this.repo.runInTransaction(() => {
      let created = 0, updated = 0, skipped = 0, modelsCreated = 0, familiesCreated = 0, auditEvents = 0, expected = 0, applied = 0;
      const idempotencyKeys: string[] = [];
      for (const c of canon) {
        if (c.action === 'skip_idempotent') { skipped += 1; continue; }
        expected += 1;
        const m = input.humanApprovalManifest[c.spec.sourceDeviceId]!;
        const brandId = this.repo.findOrCreateBrand(c.spec.brand);
        const beforeFamily = this.repo.findFamilyIdByBrandNormalized(brandId, normalizeName(c.spec.familyLabel));
        const familyId = this.repo.findOrCreateFamily(brandId, c.spec.familyLabel);
        if (!beforeFamily && familyId) familiesCreated += 1;
        const before = this.repo.findModelIdByBrandNormalized(brandId, normalizeName(c.spec.commercialModel));
        const oldValues = before ? this.repo.readGovernedProfile(before)?.values ?? null : null;
        const { modelId, reused } = this.repo.findOrCreateModel({ brandId, familyId, name: c.spec.commercialModel, releaseYear: c.spec.releaseYear });
        if (!reused) modelsCreated += 1;
        // for updates, write ONLY the approved changed columns (fill_empty + approved overwrite); never unchanged/removed.
        const writeColumns = c.hasExistingProfile
          ? c.fieldDiffs.filter((d) => d.diffAction === 'fill_empty' || (d.diffAction === 'overwrite_existing' && m.human_overwrite_approvals[d.column] === true)).map((d) => ({ column: d.column, value: d.proposedValue }))
          : c.spec.governedColumns;
        const w = this.repo.writeGovernedProfile(modelId, writeColumns, { allowUpdate: c.hasExistingProfile });
        if (w.created) created += 1; if (w.updated) updated += 1;
        applied += 1; idempotencyKeys.push(c.idempotencyKey);
        if (this.audit) {
          this.audit.record({ entityKind: 'platform', entityId: modelId, eventType: 'samsung_import_device_applied', actorId: actor.userId, atIso: input.atIso, details: {
            datasetFingerprint: input.expectedDatasetFingerprint, targetFingerprint, deviceFingerprint: c.deviceFingerprint, idempotencyKey: c.idempotencyKey,
            oldValuesHash: sha(JSON.stringify(oldValues)), newValuesHash: sha(JSON.stringify(writeColumns)), approvedFieldKeys: c.importedFieldKeys, evidenceHashes: c.evidenceHashes,
            humanApprovalManifestHash: this.manifestHash(m), expectedAction: c.action, actorUserId: actor.userId,
          } });
          auditEvents += 1;
        }
      }
      if (applied !== expected) throw new Error('reconciliation_failed');
      // run-level ledger record (persisted in the INSERT-only knowledge audit trail; see report re: dedicated table).
      if (this.audit) { this.audit.record({ entityKind: 'platform', entityId: null, eventType: 'samsung_import_run', actorId: actor.userId, atIso: input.atIso, details: { datasetFingerprint: input.expectedDatasetFingerprint, targetFingerprint, idempotencyKeys, actorUserId: actor.userId, deviceCount: canon.length, created, updated, skipped, modelsCreated, familiesCreated, status: 'applied' } }); auditEvents += 1; }
      return { created, updated, skipped, modelsCreated, familiesCreated, auditEvents, actorUserId: actor.userId, idempotencyKeys };
    });
  }
}
