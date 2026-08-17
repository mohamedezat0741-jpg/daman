// Mobile Knowledge — Governed Fact Publishing (MKI-16C). Backend service only.
//
// The SOLE writer of published facts in 16C. A claim becomes a fact ONLY through here, and ONLY when: the claim is
// human-approved (status='approved'), evidence is decisive, the field is publishable, its device is resolved, there
// is NO open conflict, the source is active, confirm===true and the actor comes from the session. The write target
// (table/column) is chosen by the Field Registry publisher — never by the renderer or the extractor. One claim =
// one atomic transaction covering: final validation -> fact write -> provenance (version_and_supersede on replace)
// -> claim status -> audit. Any failure rolls the WHOLE claim back (no partial fact/provenance/status). Idempotent:
// republishing an already-current claim writes nothing. NEVER writes products / inventory / price / POS / finance /
// messaging, nor the governed Compatibility Studio approval tables. No network, no Ollama, no embeddings.

import crypto from 'node:crypto';
import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { MobileKnowledgeRepository } from './mobile-knowledge.repository.js';
import { MobileKnowledgeAuditTrail } from './mobile-knowledge-knowledge-audit.js';
import { MobileKnowledgeClaimConflictService } from './mobile-knowledge-claim-conflict.service.js';
import { getPublishableFieldSpec, validateFieldValue, type PublishableFieldSpec } from './mobile-knowledge-field-registry.js';
import { newPublishCorrelationId, MAX_PUBLISH_BATCH, type DestinationClassification } from './mobile-knowledge-review-contract.js';

function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }
type Row = Record<string, unknown>;

// device_profile fieldKey -> PHYSICAL column on mobile_device_profiles (registry targetColumn is a logical key).
// A field without a physical column can be reviewed/approved but NOT published (honest hard-stop).
const DEVICE_PROFILE_COLUMN: Record<string, string> = {
  battery_mah: 'battery_capacity', charging_watts: 'charging_watts', chipset: 'chipset', display: 'display_type',
  os: 'os', network: 'network_summary', nfc: 'nfc_available', rear_camera: 'rear_camera_summary',
  front_camera: 'front_camera_summary', water_resistance: 'water_resistance', fingerprint: 'fingerprint_type',
};
// accessory_fact fieldKey -> (requirement_key, accessory_type, match_rule) on mobile_device_accessory_requirements
const ACCESSORY_REQUIREMENT: Record<string, { requirementKey: string; accessoryType: string; matchRule: string }> = {
  connector_type: { requirementKey: 'connector_type', accessoryType: 'charger', matchRule: 'exact' },
  min_wattage: { requirementKey: 'min_wattage', accessoryType: 'charger', matchRule: 'numeric_gte' },
  charging_standard: { requirementKey: 'charging_standard', accessoryType: 'charger', matchRule: 'standard_compatible' },
  case_fit_family: { requirementKey: 'case_fit_family', accessoryType: 'case', matchRule: 'same_family' },
  screen_fit_family: { requirementKey: 'screen_fit_family', accessoryType: 'screen_protector', matchRule: 'same_family' },
  lens_fit_family: { requirementKey: 'lens_fit_family', accessoryType: 'camera_lens_protector', matchRule: 'same_family' },
};

// TEST-ONLY controlled fault injection. These hooks are an OPTIONAL constructor dependency used exclusively by the
// rollback tests to throw at a precise point INSIDE the publish transaction; they are never wired to IPC, never
// read from env/global state, and default to undefined in production. Each is invoked with no side effects of its
// own — a hook that throws proves the whole transaction rolls back with zero partial writes.
export interface PublishFaultHooks {
  afterFactWriteBeforeProvenance?: () => void;   // fires after the fact column/row write, before provenance
  beforeAuditFinalize?: () => void;               // fires after provenance insert, before the fact-event audit + commit
}
export type PublishOutcome = 'published' | 'replaced' | 'skipped_duplicate' | 'blocked' | 'failed';
export interface DestinationRowView { rowId: string; rawValue: string; canonicalValue: string | null; sourceKind: string; sourceRef: string | null; governed: boolean; provenanceId: string | null }
export interface DestinationState {
  fieldKey: string; targetKind: string; targetId: string; rows: DestinationRowView[];
  distinctCanonicalValues: string[]; equivalentRows: number; conflictingRows: number;
  classification: DestinationClassification; governedProvenanceId: string | null;
}
export interface PublishClaimResult {
  claimId: string; outcome: PublishOutcome; reason?: string; entityKind?: string; entityId?: string;
  fieldKey?: string; value?: string; factVersion?: number; provenanceId?: string; supersededProvenanceId?: string;
}
export interface PublishReconciliation {
  selected: number; published: number; replaced: number; skippedDuplicate: number; blocked: number; failed: number; rejected: number; holds: boolean;
}

export class MobileKnowledgeFactPublishingService {
  private readonly db: SqliteHandle;
  private readonly audit: MobileKnowledgeAuditTrail;
  private readonly repo: MobileKnowledgeRepository;
  private readonly conflicts: MobileKnowledgeClaimConflictService;
  private readonly faults: PublishFaultHooks;   // test-only; undefined in production

  constructor(deps?: { db?: SqliteHandle; conflicts?: MobileKnowledgeClaimConflictService; faultHooks?: PublishFaultHooks }) {
    this.db = deps?.db ?? (singletonDb as unknown as SqliteHandle);
    this.audit = new MobileKnowledgeAuditTrail(this.db);
    this.repo = new MobileKnowledgeRepository(this.db);
    this.conflicts = deps?.conflicts ?? new MobileKnowledgeClaimConflictService({ db: this.db });
    this.faults = deps?.faultHooks ?? {};
  }
  private now(nowMs?: number): string { return new Date(typeof nowMs === 'number' ? nowMs : Date.now()).toISOString(); }

  private claimRow(claimId: string): Row | undefined {
    return this.db.prepare(
      `SELECT c.id, c.job_id AS jobId, c.raw_document_id AS documentId, c.resolved_device_model_id AS deviceModelId,
              c.field_key AS fieldKey, c.field_value_raw AS valueRaw, c.field_value_normalized AS valueNormalized, c.unit,
              c.evidence_match_method AS matchMethod, c.status, c.extractor_confidence AS confidence,
              s.is_active AS sourceActive, s.trust_tier AS trustTier
       FROM mk_extracted_claims c
       JOIN mk_raw_documents d ON d.id = c.raw_document_id
       JOIN mk_trusted_sources s ON s.id = d.source_id
       WHERE c.id = ? LIMIT 1`
    ).get(claimId) as Row | undefined;
  }

  // pure classification for one claim — no writes. Returns the plan (outcome + normalized value + spec + profile).
  private classify(claimId: string): {
    claim: Row | null; spec: PublishableFieldSpec | null; profileId: string | null; normalizedValue: string | null;
    unit: string | null; plan: 'publish' | 'replace' | 'skip' | 'blocked'; reason?: string;
  } {
    const c = this.claimRow(claimId);
    if (!c) return { claim: null, spec: null, profileId: null, normalizedValue: null, unit: null, plan: 'blocked', reason: 'claim_not_found' };
    const fieldKey = String(c.fieldKey);
    const spec = getPublishableFieldSpec(fieldKey);
    const bad = (reason: string) => ({ claim: c, spec, profileId: null as string | null, normalizedValue: null as string | null, unit: null as string | null, plan: 'blocked' as const, reason });
    if (String(c.status) !== 'approved') return bad('claim_not_approved');
    if (!['exact', 'normalized'].includes(String(c.matchMethod))) return bad('evidence_not_decisive');
    if (!spec) return bad('field_not_publishable');
    if (Number(c.sourceActive) !== 1) return bad('source_inactive');
    const deviceModelId = str(c.deviceModelId);
    if (!deviceModelId) return bad('device_not_resolved');
    if (this.conflicts.hasOpenConflict(deviceModelId, fieldKey)) return bad('conflict_open');
    // physical-target availability
    if (spec.entityKind === 'device_profile' && !DEVICE_PROFILE_COLUMN[fieldKey]) return bad('no_physical_device_column');
    if (spec.entityKind === 'accessory_fact' && !ACCESSORY_REQUIREMENT[fieldKey]) return bad('no_accessory_requirement_mapping');
    const profileId = this.repo.findProfileIdByModel(deviceModelId);
    if (!profileId) return bad('device_profile_missing');

    const normalized = spec.normalize(str(c.valueNormalized) ?? String(c.valueRaw));
    if (!normalized) return bad('value_not_normalizable');
    const unit = str(c.unit) ?? normalized.unit ?? null;
    const valid = validateFieldValue(fieldKey, { value: normalized.value, unit: unit ?? undefined });
    if (!valid.ok) return bad(`value_invalid:${valid.reason}`);

    // MKI-16C-R2: the PHYSICAL destination is the pre-publish truth source. Governed provenance alone is not enough.
    const dest = this.inspectDestinationState(spec.entityKind, profileId, fieldKey, normalized.value);
    switch (dest.classification) {
      case 'empty':
        return { claim: c, spec, profileId, normalizedValue: normalized.value, unit, plan: 'publish' };
      case 'governed_current_match':
        return { claim: c, spec, profileId, normalizedValue: normalized.value, unit, plan: 'skip', reason: 'already_current' };
      case 'governed_current_conflict':
        return { claim: c, spec, profileId, normalizedValue: normalized.value, unit, plan: 'replace' };
      case 'equivalent_only':
        // a single-valued device column can be overwritten safely (no duplicate); a multi-row accessory table must
        // NOT gain a duplicate row — it requires an explicit human adoption first.
        return spec.entityKind === 'device_profile'
          ? { claim: c, spec, profileId, normalizedValue: normalized.value, unit, plan: 'publish' }
          : bad('legacy_equivalent_requires_adoption');
      case 'conflicting_legacy_values':
        return bad('legacy_destination_conflict');
      case 'mixed_governed_and_legacy':
        return bad('mixed_governed_and_legacy');
      case 'destination_integrity_unknown':
      default:
        return bad('destination_integrity_unknown');
    }
  }

  // ---- read-only preview ----
  previewPublishing(input: { claimIds?: string[] }): { ok: true; items: PublishClaimResult[]; reconciliation: PublishReconciliation } {
    const ids = this.normalizeIds(input.claimIds);
    const items: PublishClaimResult[] = ids.map((claimId) => {
      const p = this.classify(claimId);
      const base: PublishClaimResult = { claimId, outcome: p.plan === 'publish' ? 'published' : p.plan === 'replace' ? 'replaced' : p.plan === 'skip' ? 'skipped_duplicate' : 'blocked', reason: p.reason };
      if (p.claim && p.spec) { base.entityKind = p.spec.entityKind; base.entityId = p.profileId ?? undefined; base.fieldKey = String(p.claim.fieldKey); base.value = p.normalizedValue ?? undefined; }
      return base;
    });
    return { ok: true, items, reconciliation: this.reconcile(ids.length, items, 0) };
  }

  // ---- single-claim atomic publish ----
  publishReviewedClaim(input: { claimId?: string; confirm?: boolean; actorId?: string; nowMs?: number }): { ok: true; result: PublishClaimResult; correlationId: string } {
    const claimId = str(input.claimId); const actorId = str(input.actorId);
    if (!claimId) throw new Error('claimId is required');
    if (!actorId) throw new Error('actorId is required');
    const correlationId = newPublishCorrelationId();
    if (input.confirm !== true) return { ok: true, result: { claimId, outcome: 'blocked', reason: 'confirm_required' }, correlationId };
    const result = this.publishOne(claimId, actorId, correlationId, input.nowMs);
    return { ok: true, result, correlationId };
  }

  // ---- small explicit batch (each claim atomic; no publish-all) ----
  publishReviewedClaimsBatch(input: { claimIds?: string[]; confirm?: boolean; actorId?: string; nowMs?: number }): {
    ok: true; results: PublishClaimResult[]; reconciliation: PublishReconciliation; correlationId: string; blockedByReconciliation: boolean;
  } {
    const actorId = str(input.actorId);
    if (!actorId) throw new Error('actorId is required');
    const ids = this.normalizeIds(input.claimIds);
    if (ids.length > MAX_PUBLISH_BATCH) throw new Error(`batch exceeds MAX_PUBLISH_BATCH (${MAX_PUBLISH_BATCH})`);
    const correlationId = newPublishCorrelationId();
    if (input.confirm !== true) {
      const results = ids.map((claimId) => ({ claimId, outcome: 'blocked' as PublishOutcome, reason: 'confirm_required' }));
      return { ok: true, results, reconciliation: this.reconcile(ids.length, results, 0), correlationId, blockedByReconciliation: false };
    }
    this.audit.record({ entityKind: 'platform', entityId: null, eventType: 'fact_publish_requested', actorId, details: { claimIds: ids }, correlationId, atIso: this.now(input.nowMs) });
    const results: PublishClaimResult[] = [];
    let failed = 0;
    for (const claimId of ids) {
      try { results.push(this.publishOne(claimId, actorId, correlationId, input.nowMs)); }
      catch (e) { failed += 1; results.push({ claimId, outcome: 'failed', reason: (e as Error).message.slice(0, 160) }); }
    }
    const reconciliation = this.reconcile(ids.length, results, failed);
    this.audit.record({ entityKind: 'platform', entityId: null, eventType: 'publish_reconciled', actorId, details: { ...reconciliation }, correlationId, atIso: this.now(input.nowMs) });
    return { ok: true, results, reconciliation, correlationId, blockedByReconciliation: !reconciliation.holds };
  }

  // one claim, one transaction
  private publishOne(claimId: string, actorId: string, correlationId: string, nowMs?: number): PublishClaimResult {
    const plan = this.classify(claimId);
    if (plan.plan === 'blocked') { this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'publish_failed', actorId, details: { reason: plan.reason }, correlationId, atIso: this.now(nowMs) }); return { claimId, outcome: 'blocked', reason: plan.reason }; }
    if (plan.plan === 'skip') return { claimId, outcome: 'skipped_duplicate', reason: 'already_current', fieldKey: str(plan.claim!.fieldKey) ?? undefined };
    const c = plan.claim!; const spec = plan.spec!; const profileId = plan.profileId!;
    const fieldKey = String(c.fieldKey); const value = plan.normalizedValue!; const unit = plan.unit;
    const ts = this.now(nowMs);

    this.db.exec('BEGIN');
    try {
      // 1) write the fact through the registry-selected publisher (NEVER a renderer-chosen target)
      if (spec.entityKind === 'device_profile') this.writeDeviceProfile(profileId, fieldKey, value, spec, ts);
      else this.writeAccessoryRequirement(profileId, fieldKey, value, unit, Number(c.confidence ?? 0), String(c.trustTier), ts);
      this.faults.afterFactWriteBeforeProvenance?.();   // test-only injection point (undefined in production)

      // 2) provenance (version_and_supersede on replacement)
      const existing = this.db.prepare(`SELECT id, fact_version AS factVersion, claim_id AS claimId FROM mk_fact_provenance WHERE entity_kind = ? AND entity_id = ? AND field_key = ? AND is_current = 1 LIMIT 1`).get(spec.entityKind, profileId, fieldKey) as Row | undefined;
      const newProvId = crypto.randomUUID();
      let outcome: PublishOutcome = 'published'; let factVersion = 1; let supersededProvenanceId: string | undefined;
      if (existing) {
        factVersion = Number(existing.factVersion) + 1;
        supersededProvenanceId = String(existing.id);
        // old -> non-current + link to the new row FIRST (deferred FK lets the target be inserted after)
        this.db.prepare(`UPDATE mk_fact_provenance SET is_current = 0, superseded_by_provenance_id = ? WHERE id = ?`).run(newProvId, existing.id);
        // supersede the OLD source claim (if it is a different, still-approved claim)
        if (String(existing.claimId) !== claimId) this.db.prepare(`UPDATE mk_extracted_claims SET status = 'superseded' WHERE id = ? AND status = 'approved'`).run(String(existing.claimId));
        this.audit.record({ entityKind: 'provenance', entityId: String(existing.id), eventType: 'provenance_superseded', actorId, details: { entityKind: spec.entityKind, entityId: profileId, fieldKey, oldClaimId: existing.claimId, newProvenanceId: newProvId }, correlationId, atIso: ts });
        outcome = 'replaced';
      }
      this.db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current, superseded_by_provenance_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NULL)`)
        .run(newProvId, spec.entityKind, profileId, fieldKey, claimId, factVersion, actorId, ts);
      this.audit.record({ entityKind: 'provenance', entityId: newProvId, eventType: 'provenance_created', actorId, details: { entityKind: spec.entityKind, entityId: profileId, fieldKey, claimId, factVersion }, correlationId, atIso: ts });
      this.faults.beforeAuditFinalize?.();   // test-only injection point (undefined in production)

      // 3) fact event (+ claim stays 'approved' as the live fact source; superseded handled above)
      this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: outcome === 'replaced' ? 'fact_replaced' : 'fact_published', actorId, details: { entityKind: spec.entityKind, entityId: profileId, fieldKey, value, unit, factVersion, deviceModelId: c.deviceModelId, documentId: c.documentId, jobId: c.jobId, provenanceId: newProvId }, correlationId, atIso: ts });

      this.db.exec('COMMIT');
      return { claimId, outcome, entityKind: spec.entityKind, entityId: profileId, fieldKey, value, factVersion, provenanceId: newProvId, supersededProvenanceId };
    } catch (e) {
      // ROLLBACK first, THEN record publish_failed — the failure event is written in auto-commit mode AFTER the
      // rollback, so it is a durable append-only record that the rolled-back transaction can never erase.
      try { this.db.exec('ROLLBACK'); } catch { /* ignore */ }
      this.audit.record({ entityKind: 'claim', entityId: claimId, eventType: 'publish_failed', actorId, details: { reason: (e as Error).message.slice(0, 160) }, correlationId, atIso: this.now(nowMs) });
      return { claimId, outcome: 'failed', reason: (e as Error).message.slice(0, 160) };
    }
  }

  private writeDeviceProfile(profileId: string, fieldKey: string, value: string, spec: PublishableFieldSpec, ts: string): void {
    const column = DEVICE_PROFILE_COLUMN[fieldKey];
    if (!column) throw new Error('no_physical_device_column');
    const stored = spec.valueType === 'boolean' ? (value === 'true' ? 1 : 0) : value;
    // whitelisted column name (from the code-owned map — never from the renderer)
    this.db.prepare(`UPDATE mobile_device_profiles SET ${column} = ?, updated_at = ? WHERE id = ?`).run(stored, ts, profileId);
  }

  // deterministic id of the GOVERNED accessory row for a (profile, requirement_key) — one governed row per field
  private accessoryRowId(profileId: string, requirementKey: string): string {
    return crypto.createHash('sha1').update(`ar|${profileId}|${requirementKey}`).digest('hex').slice(0, 32);
  }

  // MKI-16C-R2: read the PHYSICAL destination state (legacy + governed rows) and classify it against the claim's
  // canonical value. This is the pre-publish truth source — the publisher blocks on a conflicting/mixed/unknown
  // destination even when governed provenance is still zero. Read-only.
  inspectDestinationState(entityKind: string, profileId: string, fieldKey: string, canonicalClaimValue: string): DestinationState {
    const spec = getPublishableFieldSpec(fieldKey)!;
    // the GOVERNED value is the canonical value of the current provenance's source claim (works whether the fact
    // was published as a fresh row/column OR adopted from an existing legacy row).
    const provRow = this.db.prepare(`SELECT id, claim_id AS claimId FROM mk_fact_provenance WHERE entity_kind = ? AND entity_id = ? AND field_key = ? AND is_current = 1 LIMIT 1`).get(entityKind, profileId, fieldKey) as Row | undefined;
    const governedProvenanceId = provRow ? String(provRow.id) : null;
    let governedValue: string | null = null;
    if (provRow) {
      const gc = this.db.prepare(`SELECT field_value_raw AS raw, field_value_normalized AS norm FROM mk_extracted_claims WHERE id = ? LIMIT 1`).get(String(provRow.claimId)) as Row | undefined;
      if (gc) governedValue = spec.normalize(str(gc.norm) ?? String(gc.raw))?.value ?? null;
    }

    const rows: DestinationRowView[] = [];
    if (entityKind === 'device_profile') {
      const col = DEVICE_PROFILE_COLUMN[fieldKey];
      if (col) {
        const cur = this.db.prepare(`SELECT ${col} AS v FROM mobile_device_profiles WHERE id = ? LIMIT 1`).get(profileId) as Row | undefined;
        const v = cur ? cur.v : null;
        if (v != null && String(v).trim() !== '') {
          const canon = spec.normalize(String(v))?.value ?? null;
          rows.push({ rowId: profileId, rawValue: String(v), canonicalValue: canon, sourceKind: 'device_profile_column', sourceRef: null, governed: governedProvenanceId != null && canon === governedValue, provenanceId: governedProvenanceId });
        }
      }
    } else {
      const reqKey = ACCESSORY_REQUIREMENT[fieldKey]?.requirementKey ?? fieldKey;
      // MKI-16D: only ACTIVE rows are the operational destination — retired/superseded/invalidated rows are history
      // and never count as a conflict (governance history is inspected separately by the lifecycle service).
      const dbRows = this.db.prepare(`SELECT id, requirement_value AS v, source_kind AS sk, source_ref AS sr FROM mobile_device_accessory_requirements WHERE mobile_device_profile_id = ? AND requirement_key = ? AND lifecycle_status = 'active'`).all(profileId, reqKey) as Row[];
      for (const r of dbRows) {
        const canon = spec.normalize(String(r.v))?.value ?? null;
        rows.push({ rowId: String(r.id), rawValue: String(r.v), canonicalValue: canon, sourceKind: str(r.sk) ?? 'unknown', sourceRef: str(r.sr), governed: governedProvenanceId != null && canon === governedValue, provenanceId: governedProvenanceId != null && canon === governedValue ? governedProvenanceId : null });
      }
    }
    const hasUnparseable = rows.some((r) => r.canonicalValue == null);
    const equivalentRows = rows.filter((r) => r.canonicalValue === canonicalClaimValue).length;
    const conflictingRows = rows.filter((r) => r.canonicalValue != null && r.canonicalValue !== canonicalClaimValue).length;
    const distinctCanonicalValues = [...new Set(rows.map((r) => r.canonicalValue).filter((v): v is string => v != null))];

    let classification: DestinationClassification;
    if (hasUnparseable) classification = 'destination_integrity_unknown';
    else if (rows.length === 0) classification = 'empty';
    else if (governedProvenanceId != null) {
      if (rows.some((r) => r.canonicalValue !== governedValue)) classification = 'mixed_governed_and_legacy';
      else if (governedValue === canonicalClaimValue) classification = 'governed_current_match';
      else classification = 'governed_current_conflict';
    } else {
      classification = conflictingRows > 0 ? 'conflicting_legacy_values' : 'equivalent_only';
    }
    return { fieldKey, targetKind: entityKind, targetId: profileId, rows, distinctCanonicalValues, equivalentRows, conflictingRows, classification, governedProvenanceId };
  }

  private writeAccessoryRequirement(profileId: string, fieldKey: string, value: string, unit: string | null, confidence: number, trustTier: string, ts: string): void {
    const m = ACCESSORY_REQUIREMENT[fieldKey];
    if (!m) throw new Error('no_accessory_requirement_mapping');
    const id = this.accessoryRowId(profileId, m.requirementKey);
    const numeric = /^-?\d+(?:\.\d+)?$/.test(value) ? Number(value) : null;
    const knowledgeStatus = 'verified';
    const sourceKind = trustTier === 'T0' ? 'official' : 'other';
    const existing = this.db.prepare(`SELECT id FROM mobile_device_accessory_requirements WHERE id = ? LIMIT 1`).get(id) as Row | undefined;
    if (existing) {
      this.db.prepare(`UPDATE mobile_device_accessory_requirements SET requirement_value = ?, numeric_value = ?, unit = ?, knowledge_status = ?, confidence_score = ?, source_kind = ?, updated_at = ? WHERE id = ?`)
        .run(value, numeric, unit, knowledgeStatus, Math.max(0, Math.min(1, confidence)), sourceKind, ts, id);
    } else {
      this.db.prepare(`INSERT INTO mobile_device_accessory_requirements (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, numeric_value, unit, match_rule, is_required, knowledge_status, confidence_score, source_kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`)
        .run(id, profileId, m.accessoryType, m.requirementKey, value, numeric, unit, m.matchRule, knowledgeStatus, Math.max(0, Math.min(1, confidence)), sourceKind, ts, ts);
    }
  }

  // ---- provenance read model (Workstream J) ----
  getFactProvenanceHistory(input: { entityId?: string; fieldKey?: string }): { ok: true; entityId: string; fieldKey: string; history: Row[] } {
    const entityId = str(input.entityId); const fieldKey = str(input.fieldKey);
    if (!entityId || !fieldKey) throw new Error('entityId and fieldKey are required');
    const history = this.db.prepare(
      `SELECT p.id, p.entity_kind AS entityKind, p.field_key AS fieldKey, p.claim_id AS claimId, p.fact_version AS factVersion,
              p.approved_by AS approvedBy, p.approved_at AS approvedAt, p.is_current AS isCurrent, p.superseded_by_provenance_id AS supersededBy,
              c.field_value_raw AS valueRaw, c.field_value_normalized AS valueNormalized, c.unit, c.evidence_quote_raw AS evidenceQuote,
              s.source_name AS sourceName, s.trust_tier AS trustTier
       FROM mk_fact_provenance p
       JOIN mk_extracted_claims c ON c.id = p.claim_id
       JOIN mk_raw_documents d ON d.id = c.raw_document_id
       JOIN mk_trusted_sources s ON s.id = d.source_id
       WHERE p.entity_id = ? AND p.field_key = ? ORDER BY p.fact_version DESC`
    ).all(entityId, fieldKey) as Row[];
    return { ok: true, entityId, fieldKey, history };
  }

  // ---- MKI-16C-R2: legacy destination reconciliation (read-only preview + governed resolution) ----
  private claimDestination(claimId: string): { claim: Row; spec: PublishableFieldSpec; profileId: string; canonical: string | null } | { error: string } {
    const c = this.claimRow(claimId);
    if (!c) throw new Error('unknown claimId');
    const spec = getPublishableFieldSpec(String(c.fieldKey));
    if (!spec) return { error: 'field_not_publishable' };
    const deviceModelId = str(c.deviceModelId);
    if (!deviceModelId) return { error: 'device_not_resolved' };
    const profileId = this.repo.findProfileIdByModel(deviceModelId);
    if (!profileId) return { error: 'device_profile_missing' };
    const canonical = spec.normalize(str(c.valueNormalized) ?? String(c.valueRaw))?.value ?? null;
    return { claim: c, spec, profileId, canonical };
  }

  getLegacyDestinationConflictPreview(input: { claimId?: string }): {
    ok: true; claimId: string; error?: string; claimCanonicalValue: string | null; destination: DestinationState | null;
    proposedSafeActions: string[]; writesThatWouldHappen: string[]; rowsThatWouldRemain: number; provenanceEffect: string;
    retirementSupported: boolean; requiresHumanDecision: boolean;
  } {
    const claimId = str(input.claimId);
    if (!claimId) throw new Error('claimId is required');
    const d = this.claimDestination(claimId);
    if ('error' in d) return { ok: true, claimId, error: d.error, claimCanonicalValue: null, destination: null, proposedSafeActions: [], writesThatWouldHappen: [], rowsThatWouldRemain: 0, provenanceEffect: 'none', retirementSupported: false, requiresHumanDecision: true };
    const dest = this.inspectDestinationState(d.spec.entityKind, d.profileId, String(d.claim.fieldKey), String(d.canonical));
    const actions: string[] = [];
    let writes: string[] = []; let provEffect = 'none';
    switch (dest.classification) {
      case 'equivalent_only':
        actions.push('adopt_equivalent_legacy', 'defer');
        writes = ['provenance_v1_linking_existing_legacy_row']; provEffect = 'create_v1_no_duplicate_row';
        break;
      case 'conflicting_legacy_values':
        actions.push('choose_claim_and_retire_conflicts', 'keep_existing_legacy', 'defer');
        writes = ['blocked_until_resolved']; provEffect = 'none';
        break;
      case 'mixed_governed_and_legacy':
        actions.push('defer'); writes = ['blocked_until_reconciled']; break;
      case 'governed_current_conflict':
        actions.push('defer'); writes = ['governed_replacement_path']; break;
      case 'empty':
        actions.push('publish'); writes = ['fact_row_or_column + provenance_v1']; provEffect = 'create_v1'; break;
      case 'governed_current_match':
        writes = ['none_idempotent']; break;
      default:
        actions.push('defer'); break;
    }
    // MKI-16D: retirement is now supported via the non-destructive lifecycle (migration 125). The full governed
    // resolution (adopt / retire / keep / invalidate / defer) lives in MobileKnowledgeAccessoryFactLifecycleService.
    const retirementSupported = true;
    return {
      ok: true, claimId, claimCanonicalValue: d.canonical, destination: dest, proposedSafeActions: actions,
      writesThatWouldHappen: writes, rowsThatWouldRemain: dest.rows.length, provenanceEffect: provEffect,
      retirementSupported, requiresHumanDecision: true,
    };
  }

  private normalizeIds(claimIds?: string[]): string[] {
    const arr = Array.isArray(claimIds) ? claimIds : [];
    const seen = new Set<string>(); const out: string[] = [];
    for (const raw of arr) {
      const id = str(raw);
      if (!id) continue;
      if (!/^[0-9a-fA-F-]{8,64}$/.test(id)) throw new Error(`invalid claimId format: ${id}`);   // allowlist shape
      if (!seen.has(id)) { seen.add(id); out.push(id); }
    }
    if (out.length > MAX_PUBLISH_BATCH) throw new Error(`too many claimIds (max ${MAX_PUBLISH_BATCH})`);
    return out;
  }

  private reconcile(selected: number, items: PublishClaimResult[], failed: number): PublishReconciliation {
    const published = items.filter((i) => i.outcome === 'published').length;
    const replaced = items.filter((i) => i.outcome === 'replaced').length;
    const skippedDuplicate = items.filter((i) => i.outcome === 'skipped_duplicate').length;
    const blocked = items.filter((i) => i.outcome === 'blocked').length;
    const failedCount = items.filter((i) => i.outcome === 'failed').length || failed;
    const rejected = 0;
    const holds = selected === published + replaced + skippedDuplicate + blocked + failedCount + rejected;
    return { selected, published, replaced, skippedDuplicate, blocked, failed: failedCount, rejected, holds };
  }
}
