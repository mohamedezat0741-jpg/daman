// Mobile Knowledge — Device Knowledge 360, Provenance Explorer & Governed Read Models (MKI-16E).
//
// READ-ONLY GOVERNANCE CONSUMPTION. This service is a pure reader over the knowledge platform built in
// MKI-16A..D. It performs SELECT queries ONLY — it NEVER issues INSERT / UPDATE / DELETE / BEGIN / COMMIT /
// db.exec / prepared.run, never extracts, never calls Ollama, never approves/rejects a claim, never publishes a
// fact, never creates provenance, never retires/invalidates/supersedes a row, never touches device profiles /
// products / inventory / prices / POS / finance / messaging, and performs no network access. A static safety
// guard (mobile-knowledge-read-model-safety-guard.test.ts) scans this file to PROVE it contains no write verb.
//
// The single source of "the governed current fact" is mk_fact_provenance.is_current = 1 (one row per
// entity_kind+entity_id+field_key, enforced by ux_mk_prov_current), joined to its evidence claim. Physical
// destination rows (mobile_device_profiles columns, mobile_device_accessory_requirements) are shown only as an
// advisory "destination snapshot" — they are NEVER the governed truth and NEVER a fallback for the assistant.

import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { PUBLISHABLE_FIELDS, getPublishableFieldSpec } from './mobile-knowledge-field-registry.js';

function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }
type Row = Record<string, unknown>;

// hard read limits (Workstream: Performance — no unbounded reads)
const LIMIT_CLAIMS = 50;
const LIMIT_AUDIT = 50;
const LIMIT_HISTORY = 100;

const ACCESSORY_REQUIREMENT_KEY: Record<string, string> = {
  connector_type: 'connector_type', min_wattage: 'min_wattage', charging_standard: 'charging_standard',
  case_fit_family: 'case_fit_family', screen_fit_family: 'screen_fit_family', lens_fit_family: 'lens_fit_family',
};

export interface GovernedFactView {
  fieldKey: string; entityKind: 'device_profile' | 'accessory_fact'; provenanceId: string; factVersion: number;
  value: string | null; valueRaw: string | null; unit: string | null; approvedBy: string; approvedAt: string;
  claimId: string; claimStatus: string; evidenceQuote: string | null; evidenceMatchMethod: string | null;
  sourceName: string | null; trustTier: string | null; sourceKind: string | null;
}
export interface AccessoryDestinationRow {
  rowId: string; requirementKey: string; requirementValue: string; canonicalValue: string | null;
  lifecycleStatus: string; lifecycleVersion: number; sourceKind: string; provenanceBacked: boolean;
}
export interface IntegrityCheckResult { checkId: string; severity: 'info' | 'warning' | 'critical'; ok: boolean; count: number; sample: string[]; description: string }
export interface DeviceKnowledge360ReadModel {
  ok: true; resolved: boolean; reason?: string;
  identity: { deviceModelId: string | null; profileId: string | null; brand: string | null; model: string | null; family: string | null; releaseYear: number | null } | null;
  governedCurrentFacts: GovernedFactView[];
  historicalFactCount: number;
  accessoryDestinationRows: AccessoryDestinationRow[];
  lifecycleCounts: { active: number; retired: number; superseded: number; invalidated: number };
  claimSummary: { total: number; pending: number; approved: number; rejected: number; technicalRejected: number; superseded: number };
  openConflictCount: number;
  recentAuditEvents: Array<{ id: string; entityKind: string; eventType: string; actorId: string | null; createdAt: string }>;
  integrity: { ok: boolean; criticalCount: number; warningCount: number; checks: IntegrityCheckResult[] };
  limits: { claims: number; audit: number; history: number };
}

export class MobileKnowledgeProvenanceExplorerService {
  private readonly db: SqliteHandle;
  constructor(deps?: { db?: SqliteHandle }) { this.db = deps?.db ?? (singletonDb as unknown as SqliteHandle); }

  private reqKey(fieldKey: string): string { return ACCESSORY_REQUIREMENT_KEY[fieldKey] ?? fieldKey; }

  // ---- identity resolution (read-only; accepts deviceModelId OR profileId) ----
  private resolveIdentity(input: { deviceModelId?: string; profileId?: string }): DeviceKnowledge360ReadModel['identity'] {
    const profileId = str(input.profileId);
    const deviceModelId = str(input.deviceModelId);
    let row: Row | undefined;
    if (deviceModelId) {
      row = this.db.prepare(
        `SELECT p.id AS profileId, p.device_model_id AS deviceModelId, b.name AS brand, m.name AS model, f.name AS family, m.release_year AS releaseYear
         FROM device_models m JOIN device_brands b ON b.id = m.brand_id LEFT JOIN device_families f ON f.id = m.family_id
         LEFT JOIN mobile_device_profiles p ON p.device_model_id = m.id WHERE m.id = ? LIMIT 1`
      ).get(deviceModelId) as Row | undefined;
    } else if (profileId) {
      row = this.db.prepare(
        `SELECT p.id AS profileId, p.device_model_id AS deviceModelId, b.name AS brand, m.name AS model, f.name AS family, m.release_year AS releaseYear
         FROM mobile_device_profiles p JOIN device_models m ON m.id = p.device_model_id
         JOIN device_brands b ON b.id = m.brand_id LEFT JOIN device_families f ON f.id = m.family_id WHERE p.id = ? LIMIT 1`
      ).get(profileId) as Row | undefined;
    }
    if (!row) return null;
    return {
      deviceModelId: str(row.deviceModelId), profileId: str(row.profileId), brand: str(row.brand),
      model: str(row.model), family: str(row.family), releaseYear: row.releaseYear == null ? null : Number(row.releaseYear),
    };
  }

  // ---- governed current facts for an entity (is_current=1 only, joined to evidence) ----
  private governedCurrentFacts(entityId: string): GovernedFactView[] {
    const rows = this.db.prepare(
      `SELECT p.id AS provenanceId, p.entity_kind AS entityKind, p.field_key AS fieldKey, p.fact_version AS factVersion,
              p.approved_by AS approvedBy, p.approved_at AS approvedAt, p.claim_id AS claimId,
              c.status AS claimStatus, c.field_value_normalized AS valueNorm, c.field_value_raw AS valueRaw, c.unit AS unit,
              c.evidence_quote_raw AS evidenceQuote, c.evidence_match_method AS matchMethod,
              s.source_name AS sourceName, s.trust_tier AS trustTier, s.source_kind AS sourceKind
       FROM mk_fact_provenance p
       JOIN mk_extracted_claims c ON c.id = p.claim_id
       JOIN mk_raw_documents d ON d.id = c.raw_document_id
       JOIN mk_trusted_sources s ON s.id = d.source_id
       WHERE p.entity_id = ? AND p.is_current = 1
       ORDER BY p.entity_kind, p.field_key`
    ).all(entityId) as Row[];
    return rows.map((r) => ({
      fieldKey: String(r.fieldKey), entityKind: (String(r.entityKind) === 'accessory_fact' ? 'accessory_fact' : 'device_profile') as GovernedFactView['entityKind'],
      provenanceId: String(r.provenanceId), factVersion: Number(r.factVersion),
      value: str(r.valueNorm) ?? str(r.valueRaw), valueRaw: str(r.valueRaw), unit: str(r.unit),
      approvedBy: String(r.approvedBy), approvedAt: String(r.approvedAt), claimId: String(r.claimId),
      claimStatus: String(r.claimStatus), evidenceQuote: str(r.evidenceQuote), evidenceMatchMethod: str(r.matchMethod),
      sourceName: str(r.sourceName), trustTier: str(r.trustTier), sourceKind: str(r.sourceKind),
    }));
  }

  private historicalFactCount(entityId: string): number {
    return Number((this.db.prepare(`SELECT COUNT(*) AS n FROM mk_fact_provenance WHERE entity_id = ? AND is_current = 0`).get(entityId) as { n: number }).n);
  }

  // ---- accessory destination snapshot (physical rows; advisory, NEVER governed truth) ----
  private accessoryDestinationRows(profileId: string): AccessoryDestinationRow[] {
    const rows = this.db.prepare(
      `SELECT id, requirement_key AS rk, requirement_value AS rv, source_kind AS sk, lifecycle_status AS ls, lifecycle_version AS lv
       FROM mobile_device_accessory_requirements WHERE mobile_device_profile_id = ? ORDER BY requirement_key, created_at`
    ).all(profileId) as Row[];
    return rows.map((r) => {
      const fieldKey = String(r.rk);
      const spec = getPublishableFieldSpec(fieldKey);
      const canon = spec ? (spec.normalize(String(r.rv))?.value ?? null) : null;
      const backed = spec && spec.entityKind === 'accessory_fact'
        ? Number((this.db.prepare(`SELECT COUNT(*) AS n FROM mk_fact_provenance WHERE entity_id = ? AND field_key = ? AND is_current = 1`).get(profileId, fieldKey) as { n: number }).n) > 0
        : false;
      return {
        rowId: String(r.id), requirementKey: fieldKey, requirementValue: String(r.rv), canonicalValue: canon,
        lifecycleStatus: String(r.ls), lifecycleVersion: Number(r.lv), sourceKind: String(r.sk ?? 'unknown'), provenanceBacked: backed,
      };
    });
  }

  private lifecycleCounts(profileId: string): DeviceKnowledge360ReadModel['lifecycleCounts'] {
    const rows = this.db.prepare(
      `SELECT lifecycle_status AS ls, COUNT(*) AS n FROM mobile_device_accessory_requirements WHERE mobile_device_profile_id = ? GROUP BY lifecycle_status`
    ).all(profileId) as Array<{ ls: string; n: number }>;
    const out = { active: 0, retired: 0, superseded: 0, invalidated: 0 };
    for (const r of rows) if (r.ls in out) (out as Record<string, number>)[r.ls] = Number(r.n);
    return out;
  }

  private claimSummary(deviceModelId: string | null): DeviceKnowledge360ReadModel['claimSummary'] {
    const out = { total: 0, pending: 0, approved: 0, rejected: 0, technicalRejected: 0, superseded: 0 };
    if (!deviceModelId) return out;
    const rows = this.db.prepare(
      `SELECT status, COUNT(*) AS n FROM mk_extracted_claims WHERE resolved_device_model_id = ? GROUP BY status`
    ).all(deviceModelId) as Array<{ status: string; n: number }>;
    for (const r of rows) {
      out.total += Number(r.n);
      if (r.status === 'pending') out.pending = Number(r.n);
      else if (r.status === 'approved') out.approved = Number(r.n);
      else if (r.status === 'rejected') out.rejected = Number(r.n);
      else if (r.status === 'technical_rejected') out.technicalRejected = Number(r.n);
      else if (r.status === 'superseded') out.superseded = Number(r.n);
    }
    return out;
  }

  private recentAuditEvents(entityId: string): DeviceKnowledge360ReadModel['recentAuditEvents'] {
    const rows = this.db.prepare(
      `SELECT id, entity_kind AS entityKind, event_type AS eventType, actor_id AS actorId, created_at AS createdAt
       FROM mk_knowledge_audit_events WHERE entity_id = ? ORDER BY created_at DESC LIMIT ${LIMIT_AUDIT}`
    ).all(entityId) as Row[];
    return rows.map((r) => ({ id: String(r.id), entityKind: String(r.entityKind), eventType: String(r.eventType), actorId: str(r.actorId), createdAt: String(r.createdAt) }));
  }

  // ============================================================ Device Knowledge 360
  getDeviceKnowledge360(input: { deviceModelId?: string; profileId?: string }): DeviceKnowledge360ReadModel {
    const empty = (reason: string): DeviceKnowledge360ReadModel => ({
      ok: true, resolved: false, reason, identity: null, governedCurrentFacts: [], historicalFactCount: 0,
      accessoryDestinationRows: [], lifecycleCounts: { active: 0, retired: 0, superseded: 0, invalidated: 0 },
      claimSummary: { total: 0, pending: 0, approved: 0, rejected: 0, technicalRejected: 0, superseded: 0 },
      openConflictCount: 0, recentAuditEvents: [],
      integrity: { ok: true, criticalCount: 0, warningCount: 0, checks: [] },
      limits: { claims: LIMIT_CLAIMS, audit: LIMIT_AUDIT, history: LIMIT_HISTORY },
    });
    if (!str(input.deviceModelId) && !str(input.profileId)) return empty('deviceModelId_or_profileId_required');
    const identity = this.resolveIdentity(input);
    if (!identity) return empty('device_not_found');
    const profileId = identity.profileId;
    if (!profileId) {
      // model exists but no rich profile yet — nothing is governed for it
      const base = empty('profile_missing');
      return { ...base, resolved: true, reason: 'profile_missing', identity };
    }
    const openConflictCount = Number((this.db.prepare(`SELECT COUNT(*) AS n FROM mk_claim_conflicts WHERE status = 'open'`).get() as { n: number }).n);
    const integrity = this.computeIntegrity(profileId);
    return {
      ok: true, resolved: true, identity,
      governedCurrentFacts: this.governedCurrentFacts(profileId),
      historicalFactCount: this.historicalFactCount(profileId),
      accessoryDestinationRows: this.accessoryDestinationRows(profileId),
      lifecycleCounts: this.lifecycleCounts(profileId),
      claimSummary: this.claimSummary(identity.deviceModelId),
      openConflictCount,
      recentAuditEvents: this.recentAuditEvents(profileId),
      integrity,
      limits: { claims: LIMIT_CLAIMS, audit: LIMIT_AUDIT, history: LIMIT_HISTORY },
    };
  }

  // ============================================================ Fact Provenance Chain (versioned history)
  getFactProvenanceChain(input: { entityId?: string; fieldKey?: string }): { ok: true; entityId: string; fieldKey: string; chain: Array<Row> } {
    const entityId = str(input.entityId); const fieldKey = str(input.fieldKey);
    if (!entityId || !fieldKey) throw new Error('entityId and fieldKey are required');
    const chain = this.db.prepare(
      `SELECT p.id AS provenanceId, p.entity_kind AS entityKind, p.field_key AS fieldKey, p.fact_version AS factVersion,
              p.is_current AS isCurrent, p.superseded_by_provenance_id AS supersededBy, p.approved_by AS approvedBy, p.approved_at AS approvedAt,
              p.claim_id AS claimId, c.field_value_raw AS valueRaw, c.field_value_normalized AS valueNorm, c.unit AS unit,
              c.evidence_quote_raw AS evidenceQuote, c.evidence_match_method AS matchMethod, c.status AS claimStatus,
              s.source_name AS sourceName, s.trust_tier AS trustTier
       FROM mk_fact_provenance p
       JOIN mk_extracted_claims c ON c.id = p.claim_id
       JOIN mk_raw_documents d ON d.id = c.raw_document_id
       JOIN mk_trusted_sources s ON s.id = d.source_id
       WHERE p.entity_id = ? AND p.field_key = ? ORDER BY p.fact_version DESC LIMIT ${LIMIT_HISTORY}`
    ).all(entityId, fieldKey) as Row[];
    return { ok: true, entityId, fieldKey, chain };
  }

  // ============================================================ Claim Evidence Trace (claim -> document -> source)
  getClaimEvidenceTrace(input: { claimId?: string }): { ok: true; found: boolean; claimId: string; trace: Row | null } {
    const claimId = str(input.claimId);
    if (!claimId) throw new Error('claimId is required');
    const trace = this.db.prepare(
      `SELECT c.id AS claimId, c.field_key AS fieldKey, c.field_value_raw AS valueRaw, c.field_value_normalized AS valueNorm, c.unit AS unit,
              c.status AS claimStatus, c.evidence_quote_raw AS evidenceQuote, c.evidence_quote_normalized AS evidenceQuoteNorm,
              c.evidence_start_offset AS evidenceStart, c.evidence_end_offset AS evidenceEnd, c.evidence_match_method AS matchMethod,
              c.extractor_kind AS extractorKind, c.extractor_model AS extractorModel, c.extractor_confidence AS extractorConfidence,
              c.resolved_device_model_id AS deviceModelId, c.conflict_group_id AS conflictGroupId, c.reviewed_by AS reviewedBy, c.reviewed_at AS reviewedAt,
              d.id AS documentId, d.source_title AS sourceTitle, d.source_ref AS sourceRef, d.canonical_source_ref AS canonicalSourceRef,
              d.retrieved_at AS retrievedAt, d.capture_mode AS captureMode, d.content_sha256 AS contentSha256,
              s.id AS sourceId, s.source_name AS sourceName, s.source_kind AS sourceKind, s.trust_tier AS trustTier, s.base_domain AS baseDomain
       FROM mk_extracted_claims c
       JOIN mk_raw_documents d ON d.id = c.raw_document_id
       JOIN mk_trusted_sources s ON s.id = d.source_id
       WHERE c.id = ? LIMIT 1`
    ).get(claimId) as Row | undefined;
    return { ok: true, found: !!trace, claimId, trace: trace ?? null };
  }

  // ============================================================ Integrity Engine (read-only, NO auto-fix)
  private check(checkId: string, severity: IntegrityCheckResult['severity'], description: string, sql: string, ...params: unknown[]): IntegrityCheckResult {
    const rows = this.db.prepare(sql).all(...params) as Array<{ id?: unknown }>;
    const sample = rows.slice(0, 5).map((r) => String(r.id ?? JSON.stringify(r)));
    return { checkId, severity, ok: rows.length === 0, count: rows.length, sample, description };
  }

  getKnowledgeIntegritySummary(input?: { profileId?: string }): { ok: true; scope: string; checks: IntegrityCheckResult[]; criticalCount: number; warningCount: number; healthy: boolean } {
    const profileId = str(input?.profileId);
    const c = this.computeIntegrityChecks(profileId);
    const criticalCount = c.filter((x) => !x.ok && x.severity === 'critical').length;
    const warningCount = c.filter((x) => !x.ok && x.severity === 'warning').length;
    return { ok: true, scope: profileId ? `profile:${profileId}` : 'global', checks: c, criticalCount, warningCount, healthy: criticalCount === 0 };
  }

  private computeIntegrity(profileId: string): DeviceKnowledge360ReadModel['integrity'] {
    const checks = this.computeIntegrityChecks(profileId);
    const criticalCount = checks.filter((x) => !x.ok && x.severity === 'critical').length;
    const warningCount = checks.filter((x) => !x.ok && x.severity === 'warning').length;
    return { ok: criticalCount === 0, criticalCount, warningCount, checks };
  }

  // ~20 read-only invariant checks over the knowledge platform. Scoped to a profile when provided (entity_id),
  // else global. Each returns the offending row ids; NONE mutates anything.
  private computeIntegrityChecks(profileId: string | null): IntegrityCheckResult[] {
    const eFilter = profileId ? ` AND p.entity_id = '${profileId.replace(/'/g, "''")}'` : '';
    const registryKeys = [...PUBLISHABLE_FIELDS.keys()];
    const inList = registryKeys.map((k) => `'${k.replace(/'/g, "''")}'`).join(',') || "''";
    const checks: IntegrityCheckResult[] = [];

    // 1) duplicate current fact per (entity_kind, entity_id, field_key) — index should make this impossible
    checks.push(this.check('duplicate_current_fact', 'critical', 'more than one is_current=1 provenance per (entity_kind,entity_id,field_key)',
      `SELECT entity_kind || '|' || entity_id || '|' || field_key AS id FROM mk_fact_provenance p WHERE is_current = 1${eFilter}
       GROUP BY entity_kind, entity_id, field_key HAVING COUNT(*) > 1`));

    // 2) current fact whose claim is missing (broken evidence chain)
    checks.push(this.check('current_fact_orphan_claim', 'critical', 'is_current=1 provenance references a missing claim',
      `SELECT p.id AS id FROM mk_fact_provenance p LEFT JOIN mk_extracted_claims c ON c.id = p.claim_id WHERE p.is_current = 1 AND c.id IS NULL${eFilter}`));

    // 3) current fact whose claim is NOT approved (governed truth must come from an approved claim)
    checks.push(this.check('current_fact_claim_not_approved', 'critical', 'is_current=1 provenance backed by a non-approved claim',
      `SELECT p.id AS id FROM mk_fact_provenance p JOIN mk_extracted_claims c ON c.id = p.claim_id WHERE p.is_current = 1 AND c.status <> 'approved'${eFilter}`));

    // 4) provenance.field_key disagrees with its claim.field_key
    checks.push(this.check('provenance_claim_field_mismatch', 'critical', 'provenance.field_key differs from its claim.field_key',
      `SELECT p.id AS id FROM mk_fact_provenance p JOIN mk_extracted_claims c ON c.id = p.claim_id WHERE p.field_key <> c.field_key${eFilter}`));

    // 5) is_current=1 with a supersede link (contradiction; CHECK should forbid it)
    checks.push(this.check('current_fact_with_supersede_link', 'critical', 'is_current=1 provenance carries a superseded_by link',
      `SELECT p.id AS id FROM mk_fact_provenance p WHERE p.is_current = 1 AND p.superseded_by_provenance_id IS NOT NULL${eFilter}`));

    // 6) is_current=0 without a supersede link (dangling historical row)
    checks.push(this.check('historical_fact_without_supersede_link', 'warning', 'is_current=0 provenance with no superseded_by link',
      `SELECT p.id AS id FROM mk_fact_provenance p WHERE p.is_current = 0 AND p.superseded_by_provenance_id IS NULL${eFilter}`));

    // 7) supersede link pointing to a non-existent provenance row
    checks.push(this.check('supersede_link_broken', 'critical', 'superseded_by_provenance_id points to a missing provenance row',
      `SELECT p.id AS id FROM mk_fact_provenance p WHERE p.superseded_by_provenance_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM mk_fact_provenance q WHERE q.id = p.superseded_by_provenance_id)${eFilter}`));

    // 8) self-supersession
    checks.push(this.check('self_supersession', 'critical', 'provenance row supersedes itself',
      `SELECT p.id AS id FROM mk_fact_provenance p WHERE p.superseded_by_provenance_id = p.id${eFilter}`));

    // 9) provenance for an entity that is not a known device profile
    checks.push(this.check('provenance_unknown_profile', 'warning', 'provenance entity_id is not a known mobile_device_profiles row',
      `SELECT p.id AS id FROM mk_fact_provenance p WHERE NOT EXISTS (SELECT 1 FROM mobile_device_profiles mp WHERE mp.id = p.entity_id)${eFilter}`));

    // 10) provenance for a field_key not in the code-owned registry
    checks.push(this.check('provenance_unknown_field', 'warning', 'provenance field_key is not in the publishable Field Registry',
      `SELECT p.id AS id FROM mk_fact_provenance p WHERE p.field_key NOT IN (${inList})${eFilter}`));

    // 11) approved claim with an evidence method that is not reviewable (gate should forbid it)
    checks.push(this.check('approved_claim_bad_evidence', 'critical', 'approved claim whose evidence_match_method is not exact/normalized',
      `SELECT c.id AS id FROM mk_extracted_claims c JOIN mk_fact_provenance p ON p.claim_id = c.id
        WHERE p.is_current = 1 AND c.evidence_match_method NOT IN ('exact','normalized')${eFilter}`));

    // 12) claim referencing a missing raw document
    checks.push(this.check('claim_orphan_document', 'critical', 'claim references a missing raw document',
      `SELECT c.id AS id FROM mk_extracted_claims c LEFT JOIN mk_raw_documents d ON d.id = c.raw_document_id WHERE d.id IS NULL`));

    // 13) raw document referencing a missing trusted source
    checks.push(this.check('document_orphan_source', 'critical', 'raw document references a missing trusted source',
      `SELECT d.id AS id FROM mk_raw_documents d LEFT JOIN mk_trusted_sources s ON s.id = d.source_id WHERE s.id IS NULL`));

    // 14) active accessory row carrying retirement metadata (trigger should forbid it)
    checks.push(this.check('active_row_with_retirement_metadata', 'critical', "lifecycle_status='active' row carries retirement metadata",
      `SELECT id FROM mobile_device_accessory_requirements WHERE lifecycle_status = 'active'
        AND (retired_at IS NOT NULL OR retired_by IS NOT NULL OR retirement_reason IS NOT NULL OR superseded_by_requirement_id IS NOT NULL)
        ${profileId ? `AND mobile_device_profile_id = '${profileId.replace(/'/g, "''")}'` : ''}`));

    // 15) non-active accessory row missing retirement metadata (trigger should forbid it)
    checks.push(this.check('retired_row_missing_metadata', 'critical', "non-active lifecycle row missing retired_at/retired_by/retirement_reason",
      `SELECT id FROM mobile_device_accessory_requirements WHERE lifecycle_status <> 'active'
        AND (retired_at IS NULL OR retired_by IS NULL OR retirement_reason IS NULL)
        ${profileId ? `AND mobile_device_profile_id = '${profileId.replace(/'/g, "''")}'` : ''}`));

    // 16) supersede pointer on an accessory row that targets a missing row
    checks.push(this.check('accessory_supersede_broken', 'warning', 'superseded_by_requirement_id points to a missing accessory row',
      `SELECT a.id AS id FROM mobile_device_accessory_requirements a WHERE a.superseded_by_requirement_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM mobile_device_accessory_requirements b WHERE b.id = a.superseded_by_requirement_id)
        ${profileId ? `AND a.mobile_device_profile_id = '${profileId.replace(/'/g, "''")}'` : ''}`));

    // 17) more than one active accessory row with DIFFERENT values for the same (profile, key) — unresolved physical conflict
    checks.push(this.check('conflicting_active_accessory_values', 'warning', 'multiple active accessory rows with different values for the same requirement_key',
      `SELECT mobile_device_profile_id || '|' || requirement_key AS id FROM mobile_device_accessory_requirements
        WHERE lifecycle_status = 'active' ${profileId ? `AND mobile_device_profile_id = '${profileId.replace(/'/g, "''")}'` : ''}
        GROUP BY mobile_device_profile_id, requirement_key HAVING COUNT(DISTINCT requirement_value) > 1`));

    // 18) open conflict whose group has no claims (dangling conflict)
    checks.push(this.check('open_conflict_dangling', 'warning', 'open conflict group with no claims attached',
      `SELECT k.id AS id FROM mk_claim_conflicts k WHERE k.status = 'open'
        AND NOT EXISTS (SELECT 1 FROM mk_extracted_claims c WHERE c.conflict_group_id = k.group_key)`));

    // 19) resolved conflict missing a winning claim (CHECK should forbid it)
    checks.push(this.check('resolved_conflict_no_winner', 'critical', 'resolved conflict with no winning_claim_id',
      `SELECT id FROM mk_claim_conflicts WHERE status = 'resolved' AND winning_claim_id IS NULL`));

    // 20) fact_version sequence not starting at 1 for a (entity,field) group that has current facts
    checks.push(this.check('fact_version_not_starting_at_one', 'warning', 'a versioned fact group whose minimum fact_version is not 1',
      `SELECT entity_kind || '|' || entity_id || '|' || field_key AS id FROM mk_fact_provenance p
        WHERE 1=1${eFilter} GROUP BY entity_kind, entity_id, field_key HAVING MIN(fact_version) <> 1`));

    return checks;
  }

  // ============================================================ Assistant Safe Read Contract
  // Returns ONLY governed current facts backed by an is_current=1 provenance row + an approved claim. It NEVER
  // falls back to: an approved claim that has no provenance, the physical device_profile column, the first legacy
  // accessory row, or any retired/superseded/invalidated value. If a field is not governed, it is simply absent.
  getAssistantDeviceFacts(input: { deviceModelId?: string; profileId?: string }): {
    ok: true; resolved: boolean; reason?: string;
    device: { deviceModelId: string | null; profileId: string | null; brand: string | null; model: string | null } | null;
    facts: Array<{ fieldKey: string; entityKind: string; value: string | null; unit: string | null; provenanceId: string; factVersion: number; sourceName: string | null; trustTier: string | null; approvedAt: string }>;
    contract: { source: 'governed_provenance_is_current_only'; fallbackToApprovedClaimWithoutProvenance: false; fallbackToFirstLegacyRow: false; includesRetiredFacts: false };
  } {
    const contract = { source: 'governed_provenance_is_current_only' as const, fallbackToApprovedClaimWithoutProvenance: false as const, fallbackToFirstLegacyRow: false as const, includesRetiredFacts: false as const };
    const identity = this.resolveIdentity(input);
    if (!identity) return { ok: true, resolved: false, reason: 'device_not_found', device: null, facts: [], contract };
    if (!identity.profileId) return { ok: true, resolved: true, reason: 'profile_missing', device: { deviceModelId: identity.deviceModelId, profileId: null, brand: identity.brand, model: identity.model }, facts: [], contract };
    // is_current=1 AND claim.status='approved' — the ONLY governed path. No other source is consulted.
    const rows = this.db.prepare(
      `SELECT p.id AS provenanceId, p.entity_kind AS entityKind, p.field_key AS fieldKey, p.fact_version AS factVersion, p.approved_at AS approvedAt,
              c.field_value_normalized AS valueNorm, c.field_value_raw AS valueRaw, c.unit AS unit,
              s.source_name AS sourceName, s.trust_tier AS trustTier
       FROM mk_fact_provenance p
       JOIN mk_extracted_claims c ON c.id = p.claim_id
       JOIN mk_raw_documents d ON d.id = c.raw_document_id
       JOIN mk_trusted_sources s ON s.id = d.source_id
       WHERE p.entity_id = ? AND p.is_current = 1 AND c.status = 'approved'
       ORDER BY p.entity_kind, p.field_key`
    ).all(identity.profileId) as Row[];
    const facts = rows.map((r) => ({
      fieldKey: String(r.fieldKey), entityKind: String(r.entityKind), value: str(r.valueNorm) ?? str(r.valueRaw), unit: str(r.unit),
      provenanceId: String(r.provenanceId), factVersion: Number(r.factVersion), sourceName: str(r.sourceName), trustTier: str(r.trustTier), approvedAt: String(r.approvedAt),
    }));
    return { ok: true, resolved: true, device: { deviceModelId: identity.deviceModelId, profileId: identity.profileId, brand: identity.brand, model: identity.model }, facts, contract };
  }
}
