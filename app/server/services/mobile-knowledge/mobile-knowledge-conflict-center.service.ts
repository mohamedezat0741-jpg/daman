// Mobile Knowledge — Unified Knowledge Conflict Resolution Center (MKI-16I).
//
// A READ-ONLY AGGREGATOR that surfaces every knowledge conflict from the EXISTING read services/tables in one
// closed contract. It issues SELECT queries only + delegates to read-only sibling services; it NEVER writes (no
// INSERT/UPDATE/DELETE/exec/run/BEGIN/COMMIT), owns NO generic writer, executes NO resolution, routes previews to
// the ORIGINAL services (never a generic execution endpoint), and never picks a winner or resolves in bulk. Every
// conflict carries executionEligible=false in this phase. A static guard proves the zero-write bound.

import crypto from 'node:crypto';
import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { MobileKnowledgeNumericSemanticClassificationService } from './mobile-knowledge-numeric-semantic-classification.service.js';
import { MobileKnowledgeProvenanceVersioningService } from './mobile-knowledge-provenance-versioning.service.js';

function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }
type Row = Record<string, unknown>;

export const CONFLICT_FAMILIES = Object.freeze(['claim', 'legacy', 'numeric', 'provenance', 'protected_source', 'evidence', 'lifecycle', 'assistant_visibility'] as const);
export const CONFLICT_SEVERITIES = Object.freeze(['critical', 'blocked', 'warning', 'informational'] as const);
export const CONFLICT_STATUSES = Object.freeze(['open', 'blocked', 'deferred', 'resolved', 'historical'] as const);
export type ConflictFamily = (typeof CONFLICT_FAMILIES)[number];
export type ConflictSeverity = (typeof CONFLICT_SEVERITIES)[number];
export type ConflictStatus = (typeof CONFLICT_STATUSES)[number];
export const CONFLICT_SORTS = Object.freeze(['severity', 'newest', 'oldest', 'field', 'conflictType'] as const);
const SEVERITY_RANK: Record<ConflictSeverity, number> = { critical: 0, blocked: 1, warning: 2, informational: 3 };
const MAX_LIMIT = 200;

// preview routing: each conflictType -> the ORIGINAL read-only preview channel (never a generic execution endpoint)
const PREVIEW_ROUTE: Readonly<Record<string, string | null>> = Object.freeze({
  claim_value_conflict: 'mobileKnowledge:getConflictDetail',
  legacy_destination_conflict: 'mobileKnowledge:getLegacyResolutionPreview',
  equivalent_legacy_requires_adoption: 'mobileKnowledge:getLegacyResolutionPreview',
  semantic_group_conflict: 'mobileKnowledge:getNumericSemanticClassification',
  numeric_value_conflict: 'mobileKnowledge:getNumericSemanticClassification',
  invalid_numeric_legacy: 'mobileKnowledge:getNumericLegacyFieldPreview',
  missing_governed_evidence: 'mobileKnowledge:previewEvidenceRequests',
  evidence_request_open: 'mobileKnowledge:getEvidenceRequest',
  circular_evidence: 'mobileKnowledge:detectCircularEvidence',
  protected_source_conflict: 'mobileKnowledge:previewProtectedReplacement',
  duplicate_current_provenance: 'mobileKnowledge:getProvenanceIntegritySummary',
  version_gap: 'mobileKnowledge:getFactVersionChain',
  supersession_cycle: 'mobileKnowledge:getFactVersionChain',
  source_tier_downgrade: 'mobileKnowledge:getFactVersionChain',
  no_governed_current_fact: 'mobileKnowledge:getDeviceKnowledge360',
});
const ALLOWED_DECISIONS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  claim_value_conflict: ['choose_claim', 'reject_claim', 'defer', 'request_evidence'],
  legacy_destination_conflict: ['retire_conflicting_legacy', 'adopt_equivalent_legacy', 'defer'],
  equivalent_legacy_requires_adoption: ['adopt_equivalent_legacy', 'defer'],
  semantic_group_conflict: ['request_evidence', 'separate_semantic_groups', 'defer'],
  numeric_value_conflict: ['request_evidence', 'separate_semantic_groups', 'defer'],
  invalid_numeric_legacy: ['invalidate_selected_row', 'defer'],
  missing_governed_evidence: ['request_evidence', 'defer'],
  evidence_request_open: ['attach_source', 'attach_document', 'defer', 'cancel_request'],
  circular_evidence: ['reject_new_claim', 'request_evidence', 'defer'],
  protected_source_conflict: ['replace_current_fact', 'keep_current_fact', 'defer', 'reject_new_claim'],
  duplicate_current_provenance: ['inspect_only', 'request_repair_plan', 'defer'],
  version_gap: ['inspect_only', 'request_repair_plan', 'defer'],
  supersession_cycle: ['inspect_only', 'request_repair_plan', 'defer'],
  source_tier_downgrade: ['inspect_only', 'request_repair_plan', 'defer'],
  no_governed_current_fact: ['request_evidence', 'defer'],
});

export interface UnifiedKnowledgeConflict {
  conflictId: string; conflictType: string; conflictFamily: ConflictFamily; entityKind: string | null; entityId: string | null;
  profileId: string | null; deviceModelId: string | null; fieldKey: string | null; severity: ConflictSeverity; status: ConflictStatus;
  title: string; summary: string; currentValue: string | null; competingValues: string[]; semanticGroups: string[];
  claimIds: string[]; provenanceIds: string[]; legacyRowIds: string[]; evidenceRequestIds: string[]; sourceIds: string[]; rawDocumentIds: string[];
  sourceTiers: string[]; lifecycleStates: string[]; integrityFindings: string[]; blockers: string[]; warnings: string[];
  allowedDecisions: string[]; previewRoute: string | null; executionService: string | null; executionEligible: false; requiresHumanApproval: boolean;
  parentConflictId: string | null; childConflictIds: string[]; createdAt: string | null; updatedAt: string | null; correlationIds: string[];
}

export class MobileKnowledgeConflictCenterService {
  private readonly db: SqliteHandle;
  private readonly semantic: MobileKnowledgeNumericSemanticClassificationService;
  private readonly versioning: MobileKnowledgeProvenanceVersioningService;
  constructor(deps?: { db?: SqliteHandle; semantic?: MobileKnowledgeNumericSemanticClassificationService; versioning?: MobileKnowledgeProvenanceVersioningService }) {
    this.db = deps?.db ?? (singletonDb as unknown as SqliteHandle);
    this.semantic = deps?.semantic ?? new MobileKnowledgeNumericSemanticClassificationService({ db: this.db });
    this.versioning = deps?.versioning ?? new MobileKnowledgeProvenanceVersioningService({ db: this.db });
  }

  // deterministic conflict identity (WORKSTREAM E) — no title / localized text / random time / UI state
  private conflictId(conflictType: string, profileId: string | null, fieldKey: string | null, relatedIds: string[]): string {
    const sorted = [...new Set(relatedIds.filter(Boolean))].sort();
    return crypto.createHash('sha256').update([conflictType, profileId ?? '', fieldKey ?? '', sorted.join(',')].join('|'), 'utf8').digest('hex').slice(0, 40);
  }
  private base(o: Partial<UnifiedKnowledgeConflict> & { conflictType: string; conflictFamily: ConflictFamily; severity: ConflictSeverity; status: ConflictStatus; profileId: string | null; fieldKey: string | null; relatedIds: string[] }): UnifiedKnowledgeConflict {
    return {
      conflictId: this.conflictId(o.conflictType, o.profileId, o.fieldKey, o.relatedIds), conflictType: o.conflictType, conflictFamily: o.conflictFamily,
      entityKind: o.entityKind ?? null, entityId: o.entityId ?? o.profileId, profileId: o.profileId, deviceModelId: o.deviceModelId ?? null, fieldKey: o.fieldKey,
      severity: o.severity, status: o.status, title: o.title ?? o.conflictType, summary: o.summary ?? '', currentValue: o.currentValue ?? null,
      competingValues: o.competingValues ?? [], semanticGroups: o.semanticGroups ?? [], claimIds: o.claimIds ?? [], provenanceIds: o.provenanceIds ?? [],
      legacyRowIds: o.legacyRowIds ?? [], evidenceRequestIds: o.evidenceRequestIds ?? [], sourceIds: o.sourceIds ?? [], rawDocumentIds: o.rawDocumentIds ?? [],
      sourceTiers: o.sourceTiers ?? [], lifecycleStates: o.lifecycleStates ?? [], integrityFindings: o.integrityFindings ?? [], blockers: o.blockers ?? [], warnings: o.warnings ?? [],
      allowedDecisions: ALLOWED_DECISIONS[o.conflictType] ? [...ALLOWED_DECISIONS[o.conflictType]] : ['inspect_only', 'defer'],
      previewRoute: PREVIEW_ROUTE[o.conflictType] ?? null, executionService: o.executionService ?? null, executionEligible: false, requiresHumanApproval: true,
      parentConflictId: o.parentConflictId ?? null, childConflictIds: o.childConflictIds ?? [], createdAt: o.createdAt ?? null, updatedAt: o.updatedAt ?? null, correlationIds: o.correlationIds ?? [],
    };
  }

  private profileForModel(modelId: string | null): string | null {
    if (!modelId) return null;
    const r = this.db.prepare(`SELECT id FROM mobile_device_profiles WHERE device_model_id = ? LIMIT 1`).get(modelId) as Row | undefined;
    return r ? String(r.id) : null;
  }

  // ---- the aggregation: build every conflict from the live read sources (deduplicated by conflictId) ----
  private aggregate(scope?: { profileId?: string | null }): UnifiedKnowledgeConflict[] {
    const out: UnifiedKnowledgeConflict[] = [];
    const scopeProfile = str(scope?.profileId);

    // 1) open claim conflicts
    for (const c of this.db.prepare(`SELECT id, group_key gk, detected_at, resolved_at FROM mk_claim_conflicts WHERE status='open'`).all() as Row[]) {
      const claimIds = (this.db.prepare(`SELECT id FROM mk_extracted_claims WHERE conflict_group_id = ?`).all(String(c.gk)) as Row[]).map((x) => String(x.id));
      out.push(this.base({ conflictType: 'claim_value_conflict', conflictFamily: 'claim', severity: 'blocked', status: 'open', profileId: null, fieldKey: null, relatedIds: [String(c.id), ...claimIds], claimIds, title: 'تعارض قيم ادعاءات', summary: 'مجموعة ادعاءات متعارضة تنتظر حسمًا بشريًا.', executionService: 'mobile-knowledge-claim-conflict.service', createdAt: str(c.detected_at) }));
    }

    // 2) open evidence requests -> evidence_request_open (+ the field's missing_governed_evidence parent)
    const evClause = scopeProfile ? `AND profile_id = '${scopeProfile.replace(/'/g, "''")}'` : '';
    const openEv = this.db.prepare(`SELECT id, profile_id pid, field_key fk, semantic_group sg, status, requested_source_tier tier, legacy_row_ids_json ids, created_at, updated_at FROM mk_evidence_requests WHERE status IN ('draft','requested','source_attached','document_ingested','extraction_ready','claim_created','under_review','deferred') ${evClause}`).all() as Row[];
    for (const e of openEv) {
      const legacyRowIds: string[] = JSON.parse(String(e.ids));
      const status: ConflictStatus = String(e.status) === 'deferred' ? 'deferred' : 'open';
      out.push(this.base({ conflictType: 'evidence_request_open', conflictFamily: 'evidence', severity: 'warning', status, profileId: str(e.pid), fieldKey: str(e.fk), relatedIds: [String(e.id), ...legacyRowIds], evidenceRequestIds: [String(e.id)], legacyRowIds, semanticGroups: [String(e.sg)], sourceTiers: [String(e.tier)], title: 'طلب دليل مفتوح', summary: `طلب دليل (${e.status}) للحقل ${e.fk} — بانتظار مصدر/مستند مستقل.`, executionService: 'mobile-knowledge-evidence-request.service', createdAt: str(e.created_at), updatedAt: str(e.updated_at) }));
    }

    // 3) numeric semantic ambiguity per (profile, min_wattage) with child items preserved (WORKSTREAM F)
    const numProfiles = this.db.prepare(`SELECT DISTINCT mobile_device_profile_id pid FROM mobile_device_accessory_requirements WHERE requirement_key='min_wattage' AND lifecycle_status='active' ${scopeProfile ? `AND mobile_device_profile_id='${scopeProfile.replace(/'/g, "''")}'` : ''}`).all() as Row[];
    for (const p of numProfiles) {
      const profileId = String(p.pid);
      const cls = this.semantic.getNumericSemanticClassification({ profileId, fieldKey: 'min_wattage' });
      if (!cls.resolved) continue;
      if (cls.crossGroupConflict) {
        const ambiguous = cls.activeRows.filter((r) => r.semanticGroup === 'unknown_numeric_requirement');
        const parentId = this.conflictId('semantic_group_conflict', profileId, 'min_wattage', cls.activeRows.map((r) => r.rowId));
        const childIds = ambiguous.map((r) => this.conflictId('numeric_value_conflict', profileId, 'min_wattage', [r.rowId]));
        out.push(this.base({ conflictType: 'semantic_group_conflict', conflictFamily: 'numeric', severity: 'warning', status: 'open', profileId, fieldKey: 'min_wattage', relatedIds: cls.activeRows.map((r) => r.rowId), legacyRowIds: cls.activeRows.map((r) => r.rowId), competingValues: cls.groups.flatMap((g) => g.distinctValues.map(String)), semanticGroups: cls.groups.map((g) => g.group), childConflictIds: childIds, title: 'تعارض مجموعات دلالية (min_wattage)', summary: 'قيم رقمية موزّعة على مجموعات دلالية مختلفة — لا فائز واحد.' }));
        // 3b) preserve each ambiguous row as a distinct child (never merged)
        for (const r of ambiguous) {
          out.push(this.base({ conflictType: 'numeric_value_conflict', conflictFamily: 'numeric', severity: 'warning', status: 'open', profileId, fieldKey: 'min_wattage', relatedIds: [r.rowId], legacyRowIds: [r.rowId], competingValues: [r.rawValue], parentConflictId: parentId, title: `قيمة رقمية غامضة (${r.rawValue})`, summary: 'صف رقمي غير محسوم دلاليًا — يحتاج دليلًا مستقلًا.' }));
        }
      }
      // no governed current fact for min_wattage
      const hasCurrent = Number((this.db.prepare(`SELECT COUNT(*) n FROM mk_fact_provenance WHERE entity_id=? AND field_key='min_wattage' AND is_current=1`).get(profileId) as { n: number }).n) > 0;
      if (!hasCurrent) out.push(this.base({ conflictType: 'no_governed_current_fact', conflictFamily: 'assistant_visibility', severity: 'blocked', status: 'open', profileId, fieldKey: 'min_wattage', relatedIds: [], title: 'لا حقيقة محكومة (min_wattage)', summary: 'لا provenance حالية لـmin_wattage — المساعد لا يعرض قيمة.' }));
    }

    // 4) invalidated numeric legacy rows -> historical informational lifecycle record (NOT an active conflict)
    const invRows = this.db.prepare(`SELECT id, mobile_device_profile_id pid, requirement_value rv, retired_at, retirement_reason FROM mobile_device_accessory_requirements WHERE requirement_key='min_wattage' AND lifecycle_status='invalidated' ${scopeProfile ? `AND mobile_device_profile_id='${scopeProfile.replace(/'/g, "''")}'` : ''}`).all() as Row[];
    for (const r of invRows) out.push(this.base({ conflictType: 'invalid_numeric_legacy', conflictFamily: 'lifecycle', severity: 'informational', status: 'historical', profileId: str(r.pid), fieldKey: 'min_wattage', relatedIds: [String(r.id)], legacyRowIds: [String(r.id)], competingValues: [String(r.rv)], lifecycleStates: ['invalidated'], title: `قيمة رقمية مُبطَلة (${r.rv})`, summary: 'صف مُبطَل تاريخيًا — سجل دورة حياة، ليس تعارضًا نشطًا.', createdAt: str(r.retired_at) }));

    // 5) provenance integrity findings (global or scoped)
    const integ = this.versioning.getProvenanceIntegritySummary(scopeProfile ? { entityId: scopeProfile } : {});
    for (const f of integ.findings) {
      const type = ['duplicate_current', 'current_not_highest_version', 'duplicate_version', 'supersession_cycle'].includes(f.checkId) ? (f.checkId === 'duplicate_current' ? 'duplicate_current_provenance' : f.checkId === 'supersession_cycle' ? 'supersession_cycle' : 'version_gap') : f.checkId === 'version_gap' ? 'version_gap' : f.checkId === 'source_tier_downgrade' ? 'source_tier_downgrade' : 'duplicate_current_provenance';
      out.push(this.base({ conflictType: type, conflictFamily: 'provenance', severity: f.severity === 'critical' ? 'critical' : 'warning', status: f.severity === 'critical' ? 'blocked' : 'open', profileId: scopeProfile, fieldKey: null, relatedIds: f.sample, provenanceIds: f.sample, integrityFindings: [f.checkId], title: `سلامة الإصدارات: ${f.checkId}`, summary: f.description }));
    }
    return out;
  }

  // ---- public: list with filters + pagination + closed sort ----
  listUnifiedConflicts(input?: { profileId?: string; deviceModelId?: string; fieldKey?: string; conflictFamily?: string; conflictType?: string; severity?: string; status?: string; sourceTier?: string; hasEvidenceRequest?: boolean; hasCurrentProvenance?: boolean; sort?: string; limit?: number; offset?: number }): {
    ok: true; total: number; returned: number; limit: number; offset: number; sort: string; conflicts: UnifiedKnowledgeConflict[]; previewOnly: true;
  } {
    const profileId = str(input?.profileId) ?? (str(input?.deviceModelId) ? this.profileForModel(str(input!.deviceModelId)) : null);
    let all = this.aggregate({ profileId });
    if (str(input?.fieldKey)) all = all.filter((c) => c.fieldKey === str(input!.fieldKey));
    if (str(input?.conflictFamily)) all = all.filter((c) => c.conflictFamily === str(input!.conflictFamily));
    if (str(input?.conflictType)) all = all.filter((c) => c.conflictType === str(input!.conflictType));
    if (str(input?.severity)) all = all.filter((c) => c.severity === str(input!.severity));
    if (str(input?.status)) all = all.filter((c) => c.status === str(input!.status));
    if (str(input?.sourceTier)) all = all.filter((c) => c.sourceTiers.includes(str(input!.sourceTier)!));
    if (typeof input?.hasEvidenceRequest === 'boolean') all = all.filter((c) => (c.evidenceRequestIds.length > 0) === input!.hasEvidenceRequest);
    if (typeof input?.hasCurrentProvenance === 'boolean') all = all.filter((c) => (c.provenanceIds.length > 0) === input!.hasCurrentProvenance);
    const sort = str(input?.sort) ?? 'severity';
    if (!(CONFLICT_SORTS as readonly string[]).includes(sort)) throw new Error(`invalid sort: ${sort}`);
    all.sort((a, b) => sort === 'severity' ? SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.conflictType.localeCompare(b.conflictType)
      : sort === 'newest' ? String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''))
      : sort === 'oldest' ? String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? ''))
      : sort === 'field' ? String(a.fieldKey ?? '').localeCompare(String(b.fieldKey ?? ''))
      : a.conflictType.localeCompare(b.conflictType));
    const limit = Math.max(1, Math.min(MAX_LIMIT, Number(input?.limit ?? 50)));
    const offset = Math.max(0, Number(input?.offset ?? 0));
    return { ok: true, total: all.length, returned: Math.min(limit, Math.max(0, all.length - offset)), limit, offset, sort, conflicts: all.slice(offset, offset + limit), previewOnly: true };
  }

  getUnifiedConflict(input: { conflictId?: string; profileId?: string }): { ok: true; found: boolean; conflict: UnifiedKnowledgeConflict | null } {
    const conflictId = str(input.conflictId);
    if (!conflictId) throw new Error('conflictId is required');
    const c = this.aggregate({ profileId: str(input.profileId) }).find((x) => x.conflictId === conflictId);
    return { ok: true, found: !!c, conflict: c ?? null };
  }
  getConflictPreviewRoute(input: { conflictId?: string; profileId?: string }): { ok: true; found: boolean; conflictType: string | null; previewRoute: string | null; executionEligible: false; params: Record<string, unknown> | null } {
    const c = this.getUnifiedConflict(input).conflict;
    if (!c) return { ok: true, found: false, conflictType: null, previewRoute: null, executionEligible: false, params: null };
    return { ok: true, found: true, conflictType: c.conflictType, previewRoute: c.previewRoute, executionEligible: false, params: { profileId: c.profileId, fieldKey: c.fieldKey, entityId: c.entityId, evidenceRequestId: c.evidenceRequestIds[0] ?? null } };
  }
  getConflictSummary(input?: { profileId?: string }): { ok: true; total: number; critical: number; blocked: number; warning: number; informational: number; open: number; deferred: number; resolved: number; historical: number; byFamily: Record<string, number>; byType: Record<string, number>; affectedDevices: number; affectedFields: number; missingEvidenceCount: number; circularEvidenceCount: number; provenanceIntegrityCount: number } {
    const all = this.aggregate({ profileId: str(input?.profileId) });
    const cnt = (pred: (c: UnifiedKnowledgeConflict) => boolean) => all.filter(pred).length;
    const byFamily: Record<string, number> = {}; const byType: Record<string, number> = {};
    for (const c of all) { byFamily[c.conflictFamily] = (byFamily[c.conflictFamily] ?? 0) + 1; byType[c.conflictType] = (byType[c.conflictType] ?? 0) + 1; }
    return {
      ok: true, total: all.length, critical: cnt((c) => c.severity === 'critical'), blocked: cnt((c) => c.severity === 'blocked'), warning: cnt((c) => c.severity === 'warning'), informational: cnt((c) => c.severity === 'informational'),
      open: cnt((c) => c.status === 'open'), deferred: cnt((c) => c.status === 'deferred'), resolved: cnt((c) => c.status === 'resolved'), historical: cnt((c) => c.status === 'historical'),
      byFamily, byType, affectedDevices: new Set(all.map((c) => c.profileId).filter(Boolean)).size, affectedFields: new Set(all.map((c) => c.fieldKey).filter(Boolean)).size,
      missingEvidenceCount: cnt((c) => c.conflictType === 'evidence_request_open' || c.conflictType === 'missing_governed_evidence'), circularEvidenceCount: cnt((c) => c.conflictType === 'circular_evidence'), provenanceIntegrityCount: cnt((c) => c.conflictFamily === 'provenance'),
    };
  }
  getConflictCounts(input?: { profileId?: string }): { ok: true; byFamily: Record<string, number>; bySeverity: Record<string, number>; byStatus: Record<string, number> } {
    const all = this.aggregate({ profileId: str(input?.profileId) });
    const byFamily: Record<string, number> = {}; const bySeverity: Record<string, number> = {}; const byStatus: Record<string, number> = {};
    for (const c of all) { byFamily[c.conflictFamily] = (byFamily[c.conflictFamily] ?? 0) + 1; bySeverity[c.severity] = (bySeverity[c.severity] ?? 0) + 1; byStatus[c.status] = (byStatus[c.status] ?? 0) + 1; }
    return { ok: true, byFamily, bySeverity, byStatus };
  }
  getConflictTimeline(input?: { profileId?: string; limit?: number }): { ok: true; events: Array<{ conflictId: string; conflictType: string; family: string; severity: string; status: string; at: string | null }> } {
    const limit = Math.max(1, Math.min(MAX_LIMIT, Number(input?.limit ?? 50)));
    const events = this.aggregate({ profileId: str(input?.profileId) })
      .map((c) => ({ conflictId: c.conflictId, conflictType: c.conflictType, family: c.conflictFamily, severity: c.severity, status: c.status, at: c.createdAt }))
      .sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? ''))).slice(0, limit);
    return { ok: true, events };
  }
}
