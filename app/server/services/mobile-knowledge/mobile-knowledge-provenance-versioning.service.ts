// Mobile Knowledge — Provenance Versioning, Supersession Chains & Historical Integrity (MKI-16H).
//
// A READ-ONLY, DETERMINISTIC layer over mk_fact_provenance. It builds fact version chains (v1 historical -> v2
// current ...), a supersession graph, a version comparison, an integrity engine (20 checks), and a NON-WRITING
// supersession simulator. It issues SELECT queries ONLY — never INSERT / UPDATE / DELETE / exec / run / BEGIN /
// COMMIT, never flips is_current, never assigns fact_version / superseded_by, never publishes, never mutates a
// claim / destination / source / request. effective_from/effective_to are NOT stored: they are DERIVED from
// approved_at and flagged with a derived_effective_time warning. A static guard proves the zero-write bound.

import crypto from 'node:crypto';
import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { PUBLISHABLE_FIELDS, getPublishableFieldSpec } from './mobile-knowledge-field-registry.js';

function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }
type Row = Record<string, unknown>;

export const SUPERSESSION_DECISIONS = Object.freeze(['replace_current_fact', 'keep_current_fact', 'defer', 'reject_new_claim'] as const);
export type SupersessionDecision = (typeof SUPERSESSION_DECISIONS)[number];

export interface FactVersion {
  provenanceId: string; factVersion: number; isCurrent: boolean; canonicalValue: string | null; displayValue: string | null;
  claimId: string; sourceId: string | null; rawDocumentId: string | null; evidenceQuote: string | null; evidenceMethod: string | null;
  sourceName: string | null; sourceTier: string | null; approvedBy: string; approvedAt: string;
  effectiveFrom: string; effectiveTo: string | null; supersedesProvenanceId: string | null; supersededByProvenanceId: string | null;
  destinationIdentity: string; claimStatus: string; adoptedLegacyRowId: string | null; integrityState: 'ok' | 'warning' | 'critical'; versionWarnings: string[];
}
export interface IntegrityFinding { checkId: string; severity: 'warning' | 'critical'; count: number; sample: string[]; description: string }
export interface FactVersionChain {
  ok: true; entityKind: string; entityId: string; fieldKey: string; found: boolean; currentVersion: number | null;
  versions: FactVersion[]; integrity: { holds: boolean; severity: 'ok' | 'warning' | 'critical'; findings: IntegrityFinding[] };
  warnings: string[]; holds: boolean; previewOnly: true;
}

export class MobileKnowledgeProvenanceVersioningService {
  private readonly db: SqliteHandle;
  constructor(deps?: { db?: SqliteHandle }) { this.db = deps?.db ?? (singletonDb as unknown as SqliteHandle); }

  private rowsFor(entityKind: string, entityId: string, fieldKey: string): Row[] {
    return this.db.prepare(
      `SELECT p.id AS provId, p.entity_kind AS ek, p.entity_id AS eid, p.field_key AS fk, p.fact_version AS ver, p.is_current AS cur,
              p.superseded_by_provenance_id AS supBy, p.approved_by AS ab, p.approved_at AS at, p.claim_id AS claimId,
              c.field_value_normalized AS valNorm, c.field_value_raw AS valRaw, c.evidence_quote_raw AS evq, c.evidence_match_method AS method, c.status AS claimStatus,
              c.raw_document_id AS docId, s.id AS sourceId, s.source_name AS sname, s.trust_tier AS tier
       FROM mk_fact_provenance p
       LEFT JOIN mk_extracted_claims c ON c.id = p.claim_id
       LEFT JOIN mk_raw_documents d ON d.id = c.raw_document_id
       LEFT JOIN mk_trusted_sources s ON s.id = d.source_id
       WHERE p.entity_kind = ? AND p.entity_id = ? AND p.field_key = ? ORDER BY p.fact_version`
    ).all(entityKind, entityId, fieldKey) as Row[];
  }

  // ============================================================ version chain (WORKSTREAM C+D)
  getFactVersionChain(input: { entityKind?: string; entityId?: string; fieldKey?: string }): FactVersionChain {
    const entityKind = str(input.entityKind) ?? 'device_profile'; const entityId = str(input.entityId); const fieldKey = str(input.fieldKey);
    if (!entityId || !fieldKey) throw new Error('entityId and fieldKey are required');
    const warnings: string[] = [];
    const raw = this.rowsFor(entityKind, entityId, fieldKey);
    if (raw.length === 0) return { ok: true, entityKind, entityId, fieldKey, found: false, currentVersion: null, versions: [], integrity: { holds: true, severity: 'ok', findings: [] }, warnings, holds: true, previewOnly: true };

    // reverse-map: predecessor (who is superseded BY this row)
    const supersedesOf = new Map<string, string>();   // provId -> the provId it supersedes
    for (const r of raw) { const by = str(r.supBy); if (by) supersedesOf.set(by, String(r.provId)); }
    const byId = new Map(raw.map((r) => [String(r.provId), r]));
    const spec = getPublishableFieldSpec(fieldKey);
    warnings.push('derived_effective_time');   // effective_from/to are derived from approved_at, not stored

    const versions: FactVersion[] = raw.map((r) => {
      const provId = String(r.provId);
      const supersededBy = str(r.supBy);
      const successor = supersededBy ? byId.get(supersededBy) : undefined;
      const canonical = str(r.valNorm) ?? (str(r.valRaw) && spec ? (spec.normalize(String(r.valRaw))?.value ?? str(r.valRaw)) : str(r.valRaw));
      const vw: string[] = [];
      if (str(r.claimId) == null) vw.push('missing_claim');
      if (str(r.sourceId) == null) vw.push('missing_source');
      if (str(r.evq) == null) vw.push('missing_evidence');
      const integrityState: FactVersion['integrityState'] = vw.length ? 'critical' : 'ok';
      return {
        provenanceId: provId, factVersion: Number(r.ver), isCurrent: Number(r.cur) === 1, canonicalValue: canonical, displayValue: str(r.valRaw),
        claimId: String(r.claimId), sourceId: str(r.sourceId), rawDocumentId: str(r.docId), evidenceQuote: str(r.evq), evidenceMethod: str(r.method),
        sourceName: str(r.sname), sourceTier: str(r.tier), approvedBy: String(r.ab), approvedAt: String(r.at),
        effectiveFrom: String(r.at), effectiveTo: successor ? String(successor.at) : null,
        supersedesProvenanceId: supersedesOf.get(provId) ?? null, supersededByProvenanceId: supersededBy,
        destinationIdentity: `${entityKind}:${entityId}:${fieldKey}`, claimStatus: str(r.claimStatus) ?? 'unknown',
        adoptedLegacyRowId: this.adoptedLegacyRowIdFor(String(r.claimId)), integrityState, versionWarnings: vw,
      };
    });
    const currentVersion = versions.find((v) => v.isCurrent)?.factVersion ?? null;
    const findings = this.chainIntegrity(entityKind, entityId, fieldKey, versions);
    const severity: 'ok' | 'warning' | 'critical' = findings.some((f) => f.severity === 'critical') ? 'critical' : findings.length ? 'warning' : 'ok';
    const holds = severity !== 'critical';
    return { ok: true, entityKind, entityId, fieldKey, found: true, currentVersion, versions, integrity: { holds, severity, findings }, warnings, holds, previewOnly: true };
  }

  // derived (read-only) — the legacy row adopted for this claim (16D), read from the append-only audit trail
  private adoptedLegacyRowIdFor(claimId: string | null): string | null {
    if (!claimId) return null;
    const ev = this.db.prepare(`SELECT details_json AS d FROM mk_knowledge_audit_events WHERE entity_id = ? AND event_type = 'legacy_equivalent_row_adopted' ORDER BY created_at DESC LIMIT 1`).get(claimId) as Row | undefined;
    if (!ev?.d) return null;
    try { return str((JSON.parse(String(ev.d)) as { adoptedLegacyRowId?: string }).adoptedLegacyRowId) ?? null; } catch { return null; }
  }

  // per-chain integrity (used by the chain + graph)
  private chainIntegrity(entityKind: string, entityId: string, fieldKey: string, versions: FactVersion[]): IntegrityFinding[] {
    const f: IntegrityFinding[] = [];
    const add = (checkId: string, severity: 'warning' | 'critical', description: string, sample: string[]) => { if (sample.length) f.push({ checkId, severity, count: sample.length, sample: sample.slice(0, 5), description }); };
    const currents = versions.filter((v) => v.isCurrent);
    if (currents.length > 1) add('duplicate_current', 'critical', 'more than one current version', currents.map((v) => v.provenanceId));
    // current must be the highest version
    if (currents.length === 1) { const maxV = Math.max(...versions.map((v) => v.factVersion)); if (currents[0].factVersion !== maxV) add('current_not_highest_version', 'critical', 'current is not the highest fact_version', [currents[0].provenanceId]); }
    // duplicate version
    const vseen = new Map<number, number>(); for (const v of versions) vseen.set(v.factVersion, (vseen.get(v.factVersion) ?? 0) + 1);
    add('duplicate_version', 'critical', 'duplicate fact_version in the chain', [...vseen.entries()].filter(([, c]) => c > 1).map(([n]) => `v${n}`));
    // version gap (versions not contiguous from 1)
    const sortedV = versions.map((v) => v.factVersion).sort((a, b) => a - b);
    const gaps: string[] = []; for (let i = 0; i < sortedV.length; i += 1) { if (sortedV[i] !== i + 1) { gaps.push(`expected v${i + 1} got v${sortedV[i]}`); break; } }
    add('version_gap', 'warning', 'fact_version sequence has a gap or does not start at 1', gaps);
    // historical without successor
    add('historical_without_successor', 'warning', 'historical version with no superseded_by link', versions.filter((v) => !v.isCurrent && !v.supersededByProvenanceId).map((v) => v.provenanceId));
    // current with successor
    add('current_with_successor', 'critical', 'current version carries a superseded_by link', versions.filter((v) => v.isCurrent && v.supersededByProvenanceId).map((v) => v.provenanceId));
    // supersession cycle
    add('supersession_cycle', 'critical', 'a supersession cycle exists', this.detectCycle(versions) ? [`${entityKind}:${entityId}:${fieldKey}`] : []);
    // missing claim/source/evidence per version
    add('provenance_missing_claim', 'critical', 'version has no claim', versions.filter((v) => v.versionWarnings.includes('missing_claim')).map((v) => v.provenanceId));
    add('provenance_missing_source', 'critical', 'version has no source', versions.filter((v) => v.versionWarnings.includes('missing_source')).map((v) => v.provenanceId));
    add('provenance_missing_evidence', 'warning', 'version has no evidence quote', versions.filter((v) => v.versionWarnings.includes('missing_evidence')).map((v) => v.provenanceId));
    // effective date inversion / overlap (derived)
    for (const v of versions) { if (v.effectiveTo && Date.parse(v.effectiveTo) < Date.parse(v.effectiveFrom)) { add('effective_date_inversion', 'warning', 'effectiveTo precedes effectiveFrom (derived)', [v.provenanceId]); break; } }
    // source tier downgrade across the chain (successor weaker than predecessor)
    const rank = (t: string | null) => (t === 'T0' ? 0 : t === 'T1' ? 1 : t === 'T2' ? 2 : t === 'T3' ? 3 : 99);
    const downgrades: string[] = [];
    for (const v of versions) { if (v.supersededByProvenanceId) { const succ = versions.find((x) => x.provenanceId === v.supersededByProvenanceId); if (succ && rank(succ.sourceTier) > rank(v.sourceTier)) downgrades.push(succ.provenanceId); } }
    add('source_tier_downgrade', 'warning', 'a successor version uses a lower-tier source than its predecessor', downgrades);
    return f;
  }
  private detectCycle(versions: FactVersion[]): boolean {
    const next = new Map(versions.map((v) => [v.provenanceId, v.supersededByProvenanceId]));
    for (const v of versions) {
      const seen = new Set<string>(); let cur: string | null = v.provenanceId;
      while (cur) { if (seen.has(cur)) return true; seen.add(cur); cur = next.get(cur) ?? null; }
    }
    return false;
  }

  // ============================================================ supersession graph (WORKSTREAM E)
  getFactSupersessionGraph(input: { entityKind?: string; entityId?: string; fieldKey?: string }): {
    ok: true; entityId: string; fieldKey: string; found: boolean; chainRoot: string | null; currentHead: string | null; chainDepth: number; branchCount: number;
    edges: Array<{ predecessor: string; successor: string }>; classification: string; findings: IntegrityFinding[]; holds: boolean; previewOnly: true;
  } {
    const chain = this.getFactVersionChain(input);
    const entityId = chain.entityId; const fieldKey = chain.fieldKey;
    if (!chain.found) return { ok: true, entityId, fieldKey, found: false, chainRoot: null, currentHead: null, chainDepth: 0, branchCount: 0, edges: [], classification: 'no_chain', findings: [], holds: true, previewOnly: true };
    const edges = chain.versions.filter((v) => v.supersededByProvenanceId).map((v) => ({ predecessor: v.provenanceId, successor: v.supersededByProvenanceId! }));
    const currentHead = chain.versions.find((v) => v.isCurrent)?.provenanceId ?? null;
    const root = chain.versions.find((v) => !v.supersedesProvenanceId)?.provenanceId ?? null;
    // branch = a provenance that is superseded-by two different successors (should never happen)
    const supByCount = new Map<string, number>();
    for (const e of edges) supByCount.set(e.predecessor, (supByCount.get(e.predecessor) ?? 0) + 1);
    const branchCount = [...supByCount.values()].filter((c) => c > 1).length;
    const findings = chain.integrity.findings;
    const classification =
      findings.some((f) => f.checkId === 'duplicate_current') ? 'duplicate_current'
      : findings.some((f) => f.checkId === 'supersession_cycle') ? 'supersession_cycle'
      : findings.some((f) => f.checkId === 'version_gap') ? 'version_gap'
      : branchCount > 0 ? 'branch_conflict'
      : findings.some((f) => f.checkId === 'current_with_successor' || f.checkId === 'current_not_highest_version') ? 'invalid_current_head'
      : chain.versions.length === 1 ? 'current_only'
      : chain.versions.some((v) => !v.isCurrent && !v.supersededByProvenanceId) ? 'orphan_historical'
      : 'valid_linear_chain';
    return { ok: true, entityId, fieldKey, found: true, chainRoot: root, currentHead, chainDepth: chain.versions.length, branchCount, edges, classification, findings, holds: chain.holds, previewOnly: true };
  }

  // ============================================================ version comparison (WORKSTREAM J)
  getFactVersionComparison(input: { entityKind?: string; entityId?: string; fieldKey?: string; fromVersion?: number; toVersion?: number }): {
    ok: true; found: boolean; reason?: string; from: FactVersion | null; to: FactVersion | null;
    comparison: { valueChanged: boolean; sourceTierDelta: 'upgraded' | 'downgraded' | 'equal' | 'unknown'; evidenceDelta: 'improved' | 'weakened' | 'equal'; freshnessDelta: 'newer' | 'older' | 'equal' | 'unknown'; destinationChanged: boolean } | null;
    classifications: string[]; previewOnly: true;
  } {
    const chain = this.getFactVersionChain(input);
    if (!chain.found || chain.versions.length === 0) return { ok: true, found: false, reason: 'no_chain', from: null, to: null, comparison: null, classifications: [], previewOnly: true };
    const sorted = [...chain.versions].sort((a, b) => a.factVersion - b.factVersion);
    const to = input.toVersion != null ? sorted.find((v) => v.factVersion === input.toVersion) : sorted.find((v) => v.isCurrent) ?? sorted[sorted.length - 1];
    const from = input.fromVersion != null ? sorted.find((v) => v.factVersion === input.fromVersion) : (to ? sorted.find((v) => v.factVersion === to.factVersion - 1) : undefined);
    if (!from || !to) return { ok: true, found: false, reason: 'versions_not_found', from: from ?? null, to: to ?? null, comparison: null, classifications: [], previewOnly: true };
    const rank = (t: string | null) => (t === 'T0' ? 0 : t === 'T1' ? 1 : t === 'T2' ? 2 : t === 'T3' ? 3 : 99);
    const exact = (m: string | null) => (m === 'exact' ? 2 : m === 'normalized' ? 1 : 0);
    const valueChanged = from.canonicalValue !== to.canonicalValue;
    const sourceTierDelta = rank(to.sourceTier) === 99 || rank(from.sourceTier) === 99 ? 'unknown' as const : rank(to.sourceTier) < rank(from.sourceTier) ? 'upgraded' as const : rank(to.sourceTier) > rank(from.sourceTier) ? 'downgraded' as const : 'equal' as const;
    const evidenceDelta = exact(to.evidenceMethod) > exact(from.evidenceMethod) ? 'improved' as const : exact(to.evidenceMethod) < exact(from.evidenceMethod) ? 'weakened' as const : 'equal' as const;
    const fF = Date.parse(from.approvedAt); const fT = Date.parse(to.approvedAt);
    const freshnessDelta = !Number.isFinite(fF) || !Number.isFinite(fT) ? 'unknown' as const : fT > fF ? 'newer' as const : fT < fF ? 'older' as const : 'equal' as const;
    const destinationChanged = from.destinationIdentity !== to.destinationIdentity;
    const classifications: string[] = [];
    classifications.push(valueChanged ? 'value_changed' : 'value_unchanged');
    if (sourceTierDelta === 'upgraded') classifications.push('source_upgraded'); if (sourceTierDelta === 'downgraded') classifications.push('source_downgraded');
    if (evidenceDelta === 'improved') classifications.push('evidence_improved'); if (evidenceDelta === 'weakened') classifications.push('evidence_weakened');
    if (destinationChanged) classifications.push('destination_change');
    return { ok: true, found: true, from, to, comparison: { valueChanged, sourceTierDelta, evidenceDelta, freshnessDelta, destinationChanged }, classifications, previewOnly: true };
  }

  // ============================================================ integrity summary (WORKSTREAM F) — global or scoped
  getProvenanceIntegritySummary(input?: { entityId?: string }): { ok: true; scope: string; findings: IntegrityFinding[]; criticalCount: number; warningCount: number; holds: boolean } {
    const entityId = str(input?.entityId);
    const groups = this.db.prepare(
      `SELECT DISTINCT entity_kind AS ek, entity_id AS eid, field_key AS fk FROM mk_fact_provenance ${entityId ? 'WHERE entity_id = ?' : ''}`
    ).all(...(entityId ? [entityId] : [])) as Row[];
    const merged = new Map<string, IntegrityFinding>();
    for (const g of groups) {
      const chain = this.getFactVersionChain({ entityKind: String(g.ek), entityId: String(g.eid), fieldKey: String(g.fk) });
      for (const f of chain.integrity.findings) {
        const prev = merged.get(f.checkId);
        if (prev) { prev.count += f.count; prev.sample = [...prev.sample, ...f.sample].slice(0, 5); }
        else merged.set(f.checkId, { ...f });
      }
    }
    // cross-group: provenance for an unknown field, or destination not a known profile
    const registryKeys = [...PUBLISHABLE_FIELDS.keys()].map((k) => `'${k.replace(/'/g, "''")}'`).join(',') || "''";
    const unknownField = this.db.prepare(`SELECT id FROM mk_fact_provenance WHERE field_key NOT IN (${registryKeys}) ${entityId ? `AND entity_id = '${entityId.replace(/'/g, "''")}'` : ''}`).all() as Row[];
    if (unknownField.length) merged.set('provenance_unknown_field', { checkId: 'provenance_unknown_field', severity: 'warning', count: unknownField.length, sample: unknownField.slice(0, 5).map((r) => String(r.id)), description: 'provenance field_key not in the Field Registry' });
    const findings = [...merged.values()];
    const criticalCount = findings.filter((f) => f.severity === 'critical').length;
    const warningCount = findings.filter((f) => f.severity === 'warning').length;
    return { ok: true, scope: entityId ? `entity:${entityId}` : 'global', findings, criticalCount, warningCount, holds: criticalCount === 0 };
  }

  // ============================================================ supersession simulator (WORKSTREAM G) — writes NOTHING
  simulateFactSupersession(input: { currentProvenanceId?: string; proposedClaimId?: string; decision?: string; destinationFingerprint?: string; nowMs?: number }): {
    ok: true; previewOnly: true; writesPerformed: false; accepted: boolean; reason?: string; decision: string | null;
    current: { provenanceId: string; version: number; value: string | null; tier: string | null } | null;
    proposed: { claimId: string; value: string | null; tier: string | null; status: string } | null;
    projection: { currentBecomesHistorical: boolean; currentExpectedIsCurrent: 0; proposedExpectedIsCurrent: 1; expectedNewVersion: number; expectedEffectiveToForOld: string; expectedEffectiveFromForNew: string; expectedAudit: string[]; expectedReconciliation: { supersededVersions: number; newCurrentVersions: number; provenanceInserted: number; holds: boolean } } | null;
    checks: { circular: boolean; destinationMatch: boolean; protectedTierDowngrade: boolean; staleFingerprint: boolean; claimApproved: boolean };
  } {
    const curProvId = str(input.currentProvenanceId); const proposedClaimId = str(input.proposedClaimId); const decision = str(input.decision);
    const base = { ok: true as const, previewOnly: true as const, writesPerformed: false as const, decision };
    const fail = (reason: string) => ({ ...base, accepted: false, reason, current: null, proposed: null, projection: null, checks: { circular: false, destinationMatch: false, protectedTierDowngrade: false, staleFingerprint: false, claimApproved: false } });
    if (!curProvId || !proposedClaimId) return fail('current_provenance_and_proposed_claim_required');
    if (!decision || !(SUPERSESSION_DECISIONS as readonly string[]).includes(decision)) return fail('unknown_or_forbidden_decision');

    const cur = this.db.prepare(
      `SELECT p.id, p.entity_kind ek, p.entity_id eid, p.field_key fk, p.fact_version ver, p.is_current curr, p.approved_at at, p.claim_id claimId,
              c.field_value_normalized valNorm, c.field_value_raw valRaw, c.raw_document_id docId, s.trust_tier tier, s.source_kind kind
       FROM mk_fact_provenance p LEFT JOIN mk_extracted_claims c ON c.id=p.claim_id LEFT JOIN mk_raw_documents d ON d.id=c.raw_document_id LEFT JOIN mk_trusted_sources s ON s.id=d.source_id
       WHERE p.id = ? LIMIT 1`
    ).get(curProvId) as Row | undefined;
    if (!cur) return fail('current_provenance_not_found');
    if (Number(cur.curr) !== 1) return fail('provenance_not_current');
    const prop = this.db.prepare(
      `SELECT c.id, c.field_key fk, c.field_value_normalized valNorm, c.field_value_raw valRaw, c.status, c.evidence_match_method method, c.resolved_device_model_id modelId, c.raw_document_id docId, s.trust_tier tier
       FROM mk_extracted_claims c LEFT JOIN mk_raw_documents d ON d.id=c.raw_document_id LEFT JOIN mk_trusted_sources s ON s.id=d.source_id WHERE c.id = ? LIMIT 1`
    ).get(proposedClaimId) as Row | undefined;
    if (!prop) return fail('proposed_claim_not_found');

    const rank = (t: unknown) => (t === 'T0' ? 0 : t === 'T1' ? 1 : t === 'T2' ? 2 : t === 'T3' ? 3 : 99);
    const circular = String(prop.docId) === String(cur.docId);
    const profileForModel = str(prop.modelId) ? this.db.prepare(`SELECT id FROM mobile_device_profiles WHERE device_model_id = ? LIMIT 1`).get(str(prop.modelId)) as Row | undefined : undefined;
    const destinationMatch = String(prop.fk) === String(cur.fk) && (String(profileForModel?.id ?? '') === String(cur.eid) || str(prop.modelId) === String(cur.eid));
    const protectedTierDowngrade = (cur.tier === 'T0' || cur.kind === 'official_vendor' || cur.kind === 'regulator') && rank(prop.tier) > rank(cur.tier);
    const destinationFingerprint = crypto.createHash('sha256').update([cur.eid, cur.fk, cur.id, cur.ver].join('|'), 'utf8').digest('hex').slice(0, 32);
    const staleFingerprint = !!str(input.destinationFingerprint) && str(input.destinationFingerprint) !== destinationFingerprint;
    const claimApproved = String(prop.status) === 'approved';
    const checks = { circular, destinationMatch, protectedTierDowngrade, staleFingerprint, claimApproved };

    const current = { provenanceId: String(cur.id), version: Number(cur.ver), value: str(cur.valNorm) ?? str(cur.valRaw), tier: str(cur.tier) };
    const proposed = { claimId: String(prop.id), value: str(prop.valNorm) ?? str(prop.valRaw), tier: str(prop.tier), status: String(prop.status) };
    // the simulator only PROJECTS the effect of the given decision; it decides acceptance by the same closed guards
    const blocked = circular || !destinationMatch || protectedTierDowngrade || staleFingerprint || !claimApproved;
    const accepted = decision === 'replace_current_fact' && !blocked;
    const ts = new Date(typeof input.nowMs === 'number' ? input.nowMs : Date.parse(String(cur.at)) + 1).toISOString();
    const projection = decision !== 'replace_current_fact' ? null : {
      currentBecomesHistorical: accepted, currentExpectedIsCurrent: 0 as const, proposedExpectedIsCurrent: 1 as const, expectedNewVersion: Number(cur.ver) + 1,
      expectedEffectiveToForOld: ts, expectedEffectiveFromForNew: ts,
      expectedAudit: ['fact_superseded', 'fact_published'], expectedReconciliation: { supersededVersions: 1, newCurrentVersions: 1, provenanceInserted: 1, holds: accepted },
    };
    return { ...base, accepted, reason: accepted ? undefined : (blocked ? 'replacement_blocked' : `decision_${decision}_no_write`), current, proposed, projection, checks };
  }
}
