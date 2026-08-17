// Mobile Knowledge — Protected Source Replacement PREVIEW (MKI-16G).
//
// A READ-ONLY, DETERMINISTIC evaluator that compares a currently-governed protected fact (mk_fact_provenance
// is_current=1) against a PROPOSED replacement claim, and returns a closed governance recommendation
// (replace_current_fact | keep_current_fact | defer | reject_new_claim) WITHOUT performing any replacement. It
// issues SELECT queries ONLY — never INSERT / UPDATE / DELETE / exec / run / BEGIN / COMMIT, never publishes,
// supersedes, creates provenance/claims, attaches a source, or mutates any request/fact/source/tier. It NEVER
// executes the v1->v2 transition; it only PREDICTS proposedNextVersion. A static guard proves the zero-write bound.

import crypto from 'node:crypto';
import { db as singletonDb } from '../../db/database.js';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { getPublishableFieldSpec } from './mobile-knowledge-field-registry.js';

function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }
type Row = Record<string, unknown>;

export const REPLACEMENT_DECISIONS = Object.freeze(['replace_current_fact', 'keep_current_fact', 'defer', 'reject_new_claim'] as const);
export type ReplacementDecision = (typeof REPLACEMENT_DECISIONS)[number];

// trusted-source tier ranking (lower rank = higher authority)
const TIER_RANK: Readonly<Record<string, number>> = Object.freeze({ T0: 0, T1: 1, T2: 2, T3: 3 });
const tierRank = (t: string | null): number => (t && t in TIER_RANK ? TIER_RANK[t] : 99);
// a governed fact backed by an official/regulator T0 source is PROTECTED (replacement is policy-gated)
const PROTECTED_SOURCE_KINDS = new Set(['official_vendor', 'regulator']);
const isProtected = (tier: string | null, sourceKind: string | null): boolean => tier === 'T0' || PROTECTED_SOURCE_KINDS.has(String(sourceKind ?? ''));
const DECISIVE_EVIDENCE = new Set(['exact', 'normalized']);

export interface ReplacementPreview {
  ok: true; previewOnly: true; found: boolean; reason?: string;
  entityId: string; fieldKey: string;
  currentFact: { value: string | null; provenanceId: string; version: number; claimId: string } | null;
  currentSource: { sourceId: string; name: string | null; tier: string | null; kind: string | null; active: boolean; protected: boolean } | null;
  proposedClaim: { claimId: string; value: string | null; status: string; evidenceMethod: string | null; documentId: string } | null;
  proposedSource: { sourceId: string; name: string | null; tier: string | null; kind: string | null; active: boolean } | null;
  comparison: {
    tierCurrent: string | null; tierProposed: string | null; tierDelta: 'higher' | 'equal' | 'lower' | 'unknown';
    authorityCurrent: string | null; authorityProposed: string | null;
    evidenceExactnessProposed: string | null; freshnessComparison: 'proposed_newer' | 'current_newer' | 'equal' | 'unknown';
    canonicalValueMatch: boolean; destinationMatch: boolean;
  } | null;
  currentVersion: number | null; proposedNextVersion: number | null;
  policyChecks: { currentIsProtected: boolean; tierDowngrade: boolean; independentEvidence: boolean; claimApproved: boolean; claimPublishable: boolean; proposedSourceActive: boolean };
  circularEvidenceCheck: { circular: boolean; reason: string };
  staleFingerprintCheck: { supplied: boolean; matches: boolean; destinationFingerprint: string };
  allowedDecisions: ReplacementDecision[]; recommendation: ReplacementDecision; blockers: string[]; warnings: string[];
  writeEligibility: { replaceEligible: boolean; provenanceV2WouldBeCreated: false; anyWritePerformed: false };
}

export class MobileKnowledgeProtectedSourceReplacementService {
  private readonly db: SqliteHandle;
  constructor(deps?: { db?: SqliteHandle }) { this.db = deps?.db ?? (singletonDb as unknown as SqliteHandle); }

  private currentFactRow(entityId: string, fieldKey: string): Row | undefined {
    return this.db.prepare(
      `SELECT p.id AS provId, p.fact_version AS ver, p.claim_id AS claimId, c.field_value_normalized AS valNorm, c.field_value_raw AS valRaw,
              c.evidence_match_method AS method, c.raw_document_id AS docId, d.published_at AS pub, d.retrieved_at AS ret, d.created_at AS dcreated,
              s.id AS sourceId, s.source_name AS sname, s.trust_tier AS tier, s.source_kind AS kind, s.is_active AS active
       FROM mk_fact_provenance p JOIN mk_extracted_claims c ON c.id = p.claim_id JOIN mk_raw_documents d ON d.id = c.raw_document_id
       JOIN mk_trusted_sources s ON s.id = d.source_id
       WHERE p.entity_id = ? AND p.field_key = ? AND p.is_current = 1 LIMIT 1`
    ).get(entityId, fieldKey) as Row | undefined;
  }
  private proposedClaimRow(claimId: string): Row | undefined {
    return this.db.prepare(
      `SELECT c.id AS claimId, c.field_key AS fieldKey, c.field_value_normalized AS valNorm, c.field_value_raw AS valRaw, c.status,
              c.evidence_match_method AS method, c.resolved_device_model_id AS deviceModelId, c.raw_document_id AS docId,
              d.published_at AS pub, d.retrieved_at AS ret, d.created_at AS dcreated,
              s.id AS sourceId, s.source_name AS sname, s.trust_tier AS tier, s.source_kind AS kind, s.is_active AS active
       FROM mk_extracted_claims c JOIN mk_raw_documents d ON d.id = c.raw_document_id JOIN mk_trusted_sources s ON s.id = d.source_id
       WHERE c.id = ? LIMIT 1`
    ).get(claimId) as Row | undefined;
  }
  private profileIdForModel(deviceModelId: string | null): string | null {
    if (!deviceModelId) return null;
    const r = this.db.prepare(`SELECT id FROM mobile_device_profiles WHERE device_model_id = ? LIMIT 1`).get(deviceModelId) as Row | undefined;
    return r ? String(r.id) : null;
  }
  private freshest(pub: unknown, ret: unknown, created: unknown): number {
    for (const v of [pub, ret, created]) { const t = v ? Date.parse(String(v)) : NaN; if (Number.isFinite(t)) return t; }
    return NaN;
  }
  private fingerprint(parts: unknown[]): string {
    return crypto.createHash('sha256').update(parts.map((p) => String(p ?? '')).join('|'), 'utf8').digest('hex').slice(0, 32);
  }

  previewProtectedReplacement(input: { entityId?: string; fieldKey?: string; proposedClaimId?: string; destinationFingerprint?: string }): ReplacementPreview {
    const entityId = str(input.entityId); const fieldKey = str(input.fieldKey); const proposedClaimId = str(input.proposedClaimId);
    if (!entityId || !fieldKey) throw new Error('entityId and fieldKey are required');
    const empty = (reason: string, found = false): ReplacementPreview => ({
      ok: true, previewOnly: true, found, reason, entityId, fieldKey, currentFact: null, currentSource: null, proposedClaim: null, proposedSource: null,
      comparison: null, currentVersion: null, proposedNextVersion: null,
      policyChecks: { currentIsProtected: false, tierDowngrade: false, independentEvidence: false, claimApproved: false, claimPublishable: false, proposedSourceActive: false },
      circularEvidenceCheck: { circular: false, reason: 'not_evaluated' }, staleFingerprintCheck: { supplied: !!str(input.destinationFingerprint), matches: false, destinationFingerprint: '' },
      allowedDecisions: ['reject_new_claim', 'defer'], recommendation: 'reject_new_claim', blockers: [reason], warnings: [],
      writeEligibility: { replaceEligible: false, provenanceV2WouldBeCreated: false, anyWritePerformed: false },
    });

    const cur = this.currentFactRow(entityId, fieldKey);
    if (!cur) return empty('no_current_governed_fact');
    const destinationFingerprint = this.fingerprint([entityId, fieldKey, cur.provId, cur.ver, cur.sourceId, str(cur.valNorm) ?? str(cur.valRaw)]);
    const stale = { supplied: !!str(input.destinationFingerprint), matches: str(input.destinationFingerprint) === destinationFingerprint, destinationFingerprint };

    if (!proposedClaimId) return { ...empty('proposed_claim_required', true), currentFact: { value: str(cur.valNorm) ?? str(cur.valRaw), provenanceId: String(cur.provId), version: Number(cur.ver), claimId: String(cur.claimId) }, currentVersion: Number(cur.ver), staleFingerprintCheck: stale };
    const prop = this.proposedClaimRow(proposedClaimId);

    const currentTier = str(cur.tier); const currentKind = str(cur.kind);
    const currentIsProtected = isProtected(currentTier, currentKind);
    const currentFact = { value: str(cur.valNorm) ?? str(cur.valRaw), provenanceId: String(cur.provId), version: Number(cur.ver), claimId: String(cur.claimId) };
    const currentSource = { sourceId: String(cur.sourceId), name: str(cur.sname), tier: currentTier, kind: currentKind, active: Number(cur.active) === 1, protected: currentIsProtected };

    if (!prop) return { ...empty('proposed_claim_not_found', true), currentFact, currentSource, currentVersion: Number(cur.ver), policyChecks: { currentIsProtected, tierDowngrade: false, independentEvidence: false, claimApproved: false, claimPublishable: false, proposedSourceActive: false }, staleFingerprintCheck: stale };

    // ---- gather proposed facts ----
    const propTier = str(prop.tier); const propKind = str(prop.kind);
    const propValue = str(prop.valNorm) ?? str(prop.valRaw);
    const propMethod = str(prop.method); const propStatus = String(prop.status);
    const proposedClaim = { claimId: String(prop.claimId), value: propValue, status: propStatus, evidenceMethod: propMethod, documentId: String(prop.docId) };
    const proposedSource = { sourceId: String(prop.sourceId), name: str(prop.sname), tier: propTier, kind: propKind, active: Number(prop.active) === 1 };

    // destination: the claim's resolved device must map to this entity + same field
    const proposedProfileId = this.profileIdForModel(str(prop.deviceModelId));
    const destinationMatch = String(prop.fieldKey) === fieldKey && (proposedProfileId === entityId || str(prop.deviceModelId) === entityId);
    // circular: proposed claim reuses the SAME evidence document as the current fact (no independent evidence)
    const circular = String(prop.docId) === String(cur.docId);
    const independentEvidence = !circular;
    const claimApproved = propStatus === 'approved';
    const claimPublishable = DECISIVE_EVIDENCE.has(String(propMethod)) && claimApproved;
    const proposedSourceActive = Number(prop.active) === 1;

    const rankC = tierRank(currentTier); const rankP = tierRank(propTier);
    const tierDelta: 'higher' | 'equal' | 'lower' | 'unknown' = rankP === 99 || rankC === 99 ? 'unknown' : rankP < rankC ? 'higher' : rankP === rankC ? 'equal' : 'lower';
    const tierDowngrade = tierDelta === 'lower';
    const canonicalValueMatch = propValue != null && propValue === currentFact.value;
    const spec = getPublishableFieldSpec(fieldKey);
    const canonicalOk = !!spec && propValue != null && (spec.normalize(propValue)?.value ?? null) === propValue;

    const fC = this.freshest(cur.pub, cur.ret, cur.dcreated); const fP = this.freshest(prop.pub, prop.ret, prop.dcreated);
    const freshnessComparison: 'proposed_newer' | 'current_newer' | 'equal' | 'unknown' = !Number.isFinite(fC) || !Number.isFinite(fP) ? 'unknown' : fP > fC ? 'proposed_newer' : fP < fC ? 'current_newer' : 'equal';

    const comparison = { tierCurrent: currentTier, tierProposed: propTier, tierDelta, authorityCurrent: currentKind, authorityProposed: propKind, evidenceExactnessProposed: propMethod, freshnessComparison, canonicalValueMatch, destinationMatch };
    const policyChecks = { currentIsProtected, tierDowngrade, independentEvidence, claimApproved, claimPublishable, proposedSourceActive };
    const proposedNextVersion = Number(cur.ver) + 1;

    // ---- DETERMINISTIC decision engine (explicit precedence) ----
    const blockers: string[] = []; const warnings: string[] = [];
    let recommendation: ReplacementDecision;
    if (!destinationMatch) { blockers.push('destination_mismatch'); recommendation = 'reject_new_claim'; }
    else if (circular) { blockers.push('circular_evidence'); recommendation = 'reject_new_claim'; }
    else if (!proposedSourceActive) { blockers.push('proposed_source_inactive'); recommendation = 'reject_new_claim'; }
    else if (!claimApproved) { blockers.push('proposed_claim_not_approved'); recommendation = 'reject_new_claim'; }
    else if (!claimPublishable) { blockers.push('proposed_evidence_not_decisive'); recommendation = 'reject_new_claim'; }
    else if (!canonicalOk) { blockers.push('proposed_value_not_canonical'); recommendation = 'reject_new_claim'; }
    else if (currentIsProtected && tierDowngrade) { blockers.push('protected_source_tier_downgrade'); recommendation = 'reject_new_claim'; }
    else if (stale.supplied && !stale.matches) { blockers.push('stale_preview'); recommendation = 'reject_new_claim'; }
    else if (canonicalValueMatch) { warnings.push('proposed_value_equals_current'); recommendation = 'keep_current_fact'; }
    else if (tierDowngrade) { warnings.push('proposed_tier_lower'); recommendation = 'keep_current_fact'; }
    else if (tierDelta === 'equal' && propMethod !== 'exact') { warnings.push('equal_tier_non_exact_evidence'); recommendation = 'defer'; }
    else if (tierDelta === 'equal' && freshnessComparison === 'unknown') { warnings.push('equal_tier_unknown_freshness'); recommendation = 'defer'; }
    else { recommendation = 'replace_current_fact'; }

    // allowedDecisions is always a subset of the closed set; defer is always available except on hard reject
    const allowedDecisions: ReplacementDecision[] = recommendation === 'reject_new_claim'
      ? ['reject_new_claim', 'defer']
      : recommendation === 'replace_current_fact' ? ['replace_current_fact', 'keep_current_fact', 'defer']
      : recommendation === 'keep_current_fact' ? ['keep_current_fact', 'defer', 'reject_new_claim']
      : ['defer', 'keep_current_fact', 'reject_new_claim'];

    return {
      ok: true, previewOnly: true, found: true, entityId, fieldKey, currentFact, currentSource, proposedClaim, proposedSource,
      comparison, currentVersion: Number(cur.ver), proposedNextVersion,
      policyChecks, circularEvidenceCheck: { circular, reason: circular ? 'proposed_reuses_current_evidence_document' : 'independent_evidence_document' },
      staleFingerprintCheck: stale, allowedDecisions, recommendation, blockers, warnings,
      writeEligibility: { replaceEligible: recommendation === 'replace_current_fact', provenanceV2WouldBeCreated: false, anyWritePerformed: false },
    };
  }
}
