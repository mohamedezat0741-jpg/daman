// Mobile Knowledge — Evidence-Aware Assistant Answers (MKI-16L).
//
// A strictly READ-ONLY answer layer. It answers device-knowledge questions ONLY from GOVERNED facts: a current
// (is_current=1) provenance row backed by an APPROVED claim, exact evidence, a trusted active source and a
// registry-known field. It NEVER invents facts, NEVER falls back to a legacy accessory row / an approved claim
// without provenance / a historical version / a supplier candidate / a first row / a max/min/average "winner",
// and NEVER exposes an ungoverned number as a fact. Every fact it states carries a full citation (provenance +
// source + document + evidence). It performs NO write of any kind: no INSERT/UPDATE/DELETE, no claim/provenance/
// fact creation, no lifecycle or evidence-request transition, no import, no network, no Ollama. It holds NO direct
// SQL — it composes the existing governed READ-ONLY services (all SELECT-only) and a deterministic Arabic composer.
// A static guard proves the zero-write / no-fallback / registry-only / citation-required invariants.

import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { db as singletonDb } from '../../db/database.js';
import { MobileKnowledgeProvenanceExplorerService } from './mobile-knowledge-provenance-explorer.service.js';
import { MobileKnowledgeConflictCenterService } from './mobile-knowledge-conflict-center.service.js';
import { MobileKnowledgeEvidenceRequestService } from './mobile-knowledge-evidence-request.service.js';
import { MobileKnowledgeNumericSemanticClassificationService } from './mobile-knowledge-numeric-semantic-classification.service.js';
import { MobileKnowledgeAcquisitionReadinessService } from './mobile-knowledge-acquisition-readiness.service.js';
import { FIELD_CATALOG, resolveCanonicalKey } from './mobile-knowledge-field-catalog.js';
import { getPublishableFieldSpec, PUBLISHABLE_FIELDS } from './mobile-knowledge-field-registry.js';

type Row = Record<string, unknown>;
function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }

// ── closed vocabularies (never guessed / never free-form) ──
export type AnswerType =
  | 'governed_fact' | 'governed_fact_set' | 'compatibility_assessment' | 'coverage_summary' | 'conflict_summary'
  | 'provenance_history' | 'source_explanation' | 'missing_fact' | 'blocked_by_conflict'
  | 'blocked_by_missing_evidence' | 'unsupported_question';
export type GovernanceState =
  | 'governed_current' | 'governed_historical' | 'candidate_only' | 'legacy_unproven' | 'missing_evidence'
  | 'conflict_blocked' | 'integrity_blocked' | 'unsupported';
export type Confidence = 'verified' | 'governed' | 'limited' | 'unavailable' | 'blocked';
export type GeneratedFrom =
  | 'current_provenance' | 'field_registry' | 'conflict_center' | 'evidence_requests' | 'acquisition_readiness'
  | 'provenance_timeline' | 'lifecycle_history';
export const QUESTION_TYPES = Object.freeze([
  'device_field', 'battery_capacity', 'connector_type', 'charging_wattage', 'fact_source', 'fact_governance',
  'missing_knowledge', 'device_conflicts', 'fact_history', 'accessory_compatibility', 'acquisition_blocker',
] as const);
export type QuestionType = (typeof QUESTION_TYPES)[number];

export interface Citation {
  provenanceId: string; factVersion: number; fieldKey: string; canonicalValue: string | null; displayValue: string;
  sourceId: string | null; sourceName: string | null; sourceTier: string | null; rawDocumentId: string | null;
  documentTitle: string | null; evidenceQuote: string | null; evidenceLocation: string | null;
  approvedBy: string | null; approvedAt: string | null; isCurrent: boolean; integrityState: 'holds' | 'warning' | 'critical';
}
export interface GovernedFact {
  fieldKey: string; fieldLabelAr: string; entityKind: string; canonicalValue: string | null; displayValue: string;
  unit: string | null; factVersion: number; governanceState: GovernanceState; citation: Citation;
}
export interface GovernedKnowledgeAnswer {
  found: boolean; answerType: AnswerType; entityKind: 'device' | 'accessory' | 'none';
  entityId: string | null; profileId: string | null; deviceModelId: string | null; questionType: QuestionType | 'unknown';
  answerText: string; facts: GovernedFact[]; citations: Citation[]; evidence: Array<{ fieldKey: string; quote: string | null; location: string | null; sourceName: string | null }>;
  confidence: Confidence; governanceState: GovernanceState; integrityState: 'holds' | 'warning' | 'critical';
  conflictState: 'none' | 'open' | 'blocked'; missingFields: string[]; blockers: string[]; warnings: string[];
  openEvidenceRequests: Array<{ id: string; fieldKey: string; semanticGroup: string; requestedTier: string; status: string }>;
  legacyValuesPresent: boolean; legacyValuesExposedAsFacts: false; clarificationNeeded: boolean;
  recommendedHumanAction: string | null; generatedFrom: GeneratedFrom[]; readOnly: true; details: boolean;
}
export interface CompatibilityAssessment {
  itemKind: string; deviceId: string | null; accessoryReference: Record<string, unknown> | null;
  result: 'confirmed' | 'likely' | 'unknown' | 'blocked' | 'incompatible';
  supportingFacts: GovernedFact[]; missingFacts: string[]; blockers: string[]; warnings: string[];
  confidence: Confidence; humanReviewRequired: boolean; answerText: string; readOnly: true;
}

export interface AssistantQuestionInput {
  profileId?: string; deviceModelId?: string; questionType?: string; fieldKey?: string;
  accessoryReference?: { kind?: string; connector?: string; wattage?: number; family?: string };
  fileId?: string; details?: boolean;
}

const LABEL = (fieldKey: string): string => FIELD_CATALOG.get(fieldKey)?.labelAr ?? fieldKey;
// the numeric wattage requirement domain is legacy/ungoverned and semantically ambiguous — never a governed fact
const AMBIGUOUS_WATTAGE_WARNING = 'legacy_numeric_values_require_governance';

// closed ARABIC alias index -> canonical field key. Built from each catalog field's Arabic label (except the
// ungoverned/ambiguous wattage domain, which must be reached only via the charging_wattage intent) plus a few
// common phrasings. Unknown Arabic is never guessed — it resolves to null.
const AR_NORM = (s: string): string => s.trim().replace(/\s+/g, ' ').replace(/^ال/, '');
const ARABIC_ALIAS_INDEX: ReadonlyMap<string, string> = (() => {
  const m = new Map<string, string>();
  for (const [key, spec] of FIELD_CATALOG) { if (key === 'charging_watts' || key === 'min_wattage') continue; m.set(AR_NORM(spec.labelAr), key); }
  const extra: Array<[string, string]> = [
    ['بطارية', 'battery_mah'], ['سعة البطارية', 'battery_mah'], ['الموصل', 'connector_type'], ['منفذ الشحن', 'connector_type'],
    ['المنفذ', 'connector_type'], ['الشاشة', 'display'], ['المعالج', 'chipset'], ['الوزن', 'weight'],
  ];
  for (const [ar, key] of extra) m.set(AR_NORM(ar), key);
  return m;
})();

export class MobileKnowledgeAssistantService {
  private readonly explorer: MobileKnowledgeProvenanceExplorerService;
  private readonly conflicts: MobileKnowledgeConflictCenterService;
  private readonly evidence: MobileKnowledgeEvidenceRequestService;
  private readonly numericSemantic: MobileKnowledgeNumericSemanticClassificationService;
  private readonly acquisition: MobileKnowledgeAcquisitionReadinessService;

  constructor(deps?: { db?: SqliteHandle }) {
    const db = deps?.db ?? (singletonDb as unknown as SqliteHandle);
    this.explorer = new MobileKnowledgeProvenanceExplorerService({ db });
    this.conflicts = new MobileKnowledgeConflictCenterService({ db });
    this.evidence = new MobileKnowledgeEvidenceRequestService({ db });
    this.numericSemantic = new MobileKnowledgeNumericSemanticClassificationService({ db });
    this.acquisition = new MobileKnowledgeAcquisitionReadinessService({ db });
  }

  // ---- identity + field resolution (registry-only) ----
  private resolveIdentity(input: AssistantQuestionInput): { profileId: string; deviceModelId: string | null; brand: string | null; model: string | null } | null {
    const k360 = this.explorer.getDeviceKnowledge360({ profileId: str(input.profileId) ?? undefined, deviceModelId: str(input.deviceModelId) ?? undefined });
    if (!k360.resolved || !k360.identity || !k360.identity.profileId) return null;
    return { profileId: k360.identity.profileId, deviceModelId: k360.identity.deviceModelId, brand: k360.identity.brand, model: k360.identity.model };
  }
  // resolve a field question to a canonical registry key; unknown -> null (never guessed). English aliases resolve via
  // the closed catalog alias index; Arabic phrasings via the closed Arabic alias index. The ungoverned/ambiguous
  // wattage domain never resolves to a field key here — it is answerable only via the charging_wattage intent.
  resolveFieldKey(raw: string | undefined): string | null {
    if (!raw) return null;
    return resolveCanonicalKey(raw) ?? ARABIC_ALIAS_INDEX.get(AR_NORM(raw)) ?? null;
  }

  private integrityStateFor(profileId: string): 'holds' | 'warning' | 'critical' {
    const s = this.explorer.getKnowledgeIntegritySummary({ profileId });
    return s.criticalCount > 0 ? 'critical' : s.warningCount > 0 ? 'warning' : 'holds';
  }
  private fieldConflictState(profileId: string, fieldKey: string): 'none' | 'open' | 'blocked' {
    const r = this.conflicts.listUnifiedConflicts({ profileId, fieldKey });
    const list = (r as { conflicts?: Array<{ severity?: string; status?: string }> }).conflicts ?? [];
    const open = list.filter((c) => c.status !== 'resolved' && c.status !== 'historical');
    if (open.length === 0) return 'none';
    return open.some((c) => c.severity === 'critical' || c.severity === 'blocked') ? 'blocked' : 'open';
  }
  private openEvidenceRequests(profileId: string, fieldKey?: string): GovernedKnowledgeAnswer['openEvidenceRequests'] {
    const r = this.evidence.listEvidenceRequests({ profileId, fieldKey });
    const OPEN = new Set(['draft', 'requested', 'source_attached', 'document_ingested', 'extraction_ready', 'claim_created', 'under_review', 'deferred']);
    return (r.requests as Row[]).filter((x) => OPEN.has(String(x.status)))
      .map((x) => ({ id: String(x.id), fieldKey: String(x.field_key), semanticGroup: String(x.semantic_group), requestedTier: String(x.requested_source_tier), status: String(x.status) }));
  }

  // ---- build a citation for the CURRENT governed version of a field (or null if not governed) ----
  private governedCitation(profileId: string, fieldKey: string): Citation | null {
    const chain = this.explorer.getFactProvenanceChain({ entityId: profileId, fieldKey }).chain as Row[];
    const current = chain.find((r) => Number(r.isCurrent) === 1);
    if (!current) return null;
    if (String(current.claimStatus) !== 'approved') return null;   // governed truth MUST come from an approved claim
    const trace = this.explorer.getClaimEvidenceTrace({ claimId: String(current.claimId) }).trace as Row | null;
    const rawValue = str(current.valueNorm) ?? str(current.valueRaw) ?? '';
    const spec = getPublishableFieldSpec(fieldKey);
    const canonical = spec ? (spec.normalize(rawValue)?.value ?? null) : rawValue;
    const unit = str(current.unit);
    const displayValue = unit ? `${rawValue} ${unit}` : rawValue;
    const evLoc = trace && trace.evidenceStart != null && trace.evidenceEnd != null ? `chars ${trace.evidenceStart}-${trace.evidenceEnd}` : null;
    return {
      provenanceId: String(current.provenanceId), factVersion: Number(current.factVersion), fieldKey,
      canonicalValue: canonical, displayValue, sourceId: trace ? str(trace.sourceId) : null,
      sourceName: str(current.sourceName), sourceTier: str(current.trustTier), rawDocumentId: trace ? str(trace.documentId) : null,
      documentTitle: trace ? str(trace.sourceTitle) : null, evidenceQuote: str(current.evidenceQuote), evidenceLocation: evLoc,
      approvedBy: str(current.approvedBy), approvedAt: str(current.approvedAt), isCurrent: true,
      integrityState: this.integrityStateFor(profileId),
    };
  }

  private confidenceFor(citation: Citation, matchMethod: string | null, conflictState: 'none' | 'open' | 'blocked'): Confidence {
    // only a CRITICAL integrity finding or a blocking conflict blocks a fact; an unrelated non-critical warning
    // elsewhere on the profile is surfaced as a warning note but does not downgrade a clean T0 fact.
    if (conflictState === 'blocked' || citation.integrityState === 'critical') return 'blocked';
    const goodEvidence = matchMethod === 'exact' || matchMethod === 'normalized';
    if (citation.sourceTier === 'T0' && goodEvidence && conflictState === 'none') return 'verified';
    if (goodEvidence && conflictState === 'none') return 'governed';
    return 'limited';
  }

  private emptyAnswer(qt: QuestionType | 'unknown', profileId: string | null, deviceModelId: string | null): GovernedKnowledgeAnswer {
    return {
      found: false, answerType: 'unsupported_question', entityKind: 'none', entityId: profileId, profileId, deviceModelId,
      questionType: qt, answerText: '', facts: [], citations: [], evidence: [], confidence: 'unavailable',
      governanceState: 'unsupported', integrityState: 'holds', conflictState: 'none', missingFields: [], blockers: [],
      warnings: [], openEvidenceRequests: [], legacyValuesPresent: false, legacyValuesExposedAsFacts: false,
      clarificationNeeded: false, recommendedHumanAction: null, generatedFrom: [], readOnly: true, details: false,
    };
  }

  // ============================================================ a single governed field fact
  answerFieldQuestion(input: AssistantQuestionInput): GovernedKnowledgeAnswer {
    const details = input.details === true;
    const identity = this.resolveIdentity(input);
    const fieldKey = this.resolveFieldKey(input.fieldKey);
    if (!identity) return this.compose({ ...this.emptyAnswer('device_field', str(input.profileId), str(input.deviceModelId)), answerType: 'unsupported_question', governanceState: 'unsupported', details, blockers: ['device_not_found'] });
    if (!fieldKey || !FIELD_CATALOG.has(fieldKey)) {
      return this.compose({ ...this.emptyAnswer('device_field', identity.profileId, identity.deviceModelId), profileId: identity.profileId, entityId: identity.profileId, deviceModelId: identity.deviceModelId, answerType: 'unsupported_question', governanceState: 'unsupported', clarificationNeeded: true, blockers: ['unknown_or_ambiguous_field'], details });
    }
    return this.answerGovernedField(identity, fieldKey, 'device_field', details);
  }

  private answerGovernedField(identity: { profileId: string; deviceModelId: string | null }, fieldKey: string, qt: QuestionType, details: boolean): GovernedKnowledgeAnswer {
    const base = this.emptyAnswer(qt, identity.profileId, identity.deviceModelId);
    base.profileId = identity.profileId; base.entityId = identity.profileId; base.deviceModelId = identity.deviceModelId;
    base.details = details;
    const integrityState = this.integrityStateFor(identity.profileId);
    const conflictState = this.fieldConflictState(identity.profileId, fieldKey);
    base.integrityState = integrityState; base.conflictState = conflictState;
    const citation = this.governedCitation(identity.profileId, fieldKey);
    const openReqs = this.openEvidenceRequests(identity.profileId, fieldKey);
    base.openEvidenceRequests = openReqs;

    if (!citation) {
      // NO governed current fact — never fall back to legacy/candidate/historical
      const legacy = this.legacyPresence(identity.profileId, fieldKey);
      base.legacyValuesPresent = legacy.present;
      base.missingFields = [fieldKey];
      base.governanceState = conflictState === 'blocked' ? 'conflict_blocked' : integrityState === 'critical' ? 'integrity_blocked' : 'missing_evidence';
      base.answerType = conflictState === 'blocked' ? 'blocked_by_conflict' : openReqs.length > 0 ? 'blocked_by_missing_evidence' : 'missing_fact';
      base.confidence = conflictState === 'blocked' || integrityState === 'critical' ? 'blocked' : 'unavailable';
      base.found = false;
      if (legacy.present) base.warnings.push(legacy.ambiguous ? AMBIGUOUS_WATTAGE_WARNING : 'legacy_values_present_but_ungoverned');
      base.generatedFrom = ['current_provenance', 'field_registry', ...(openReqs.length ? ['evidence_requests' as const] : []), ...(conflictState !== 'none' ? ['conflict_center' as const] : [])];
      base.recommendedHumanAction = openReqs.length > 0 ? 'attach_independent_evidence_and_govern' : 'raise_evidence_request';
      return this.compose(base);
    }

    // governed current fact found
    const spec = FIELD_CATALOG.get(fieldKey)!;
    const matchMethod = this.matchMethodFor(identity.profileId, fieldKey);
    const confidence = this.confidenceFor(citation, matchMethod, conflictState);
    const fact: GovernedFact = {
      fieldKey, fieldLabelAr: spec.labelAr, entityKind: spec.group === 'accessories' || fieldKey === 'connector_type' ? 'accessory_fact' : 'device_profile',
      canonicalValue: citation.canonicalValue, displayValue: citation.displayValue, unit: FIELD_CATALOG.get(fieldKey)?.unit ?? null,
      factVersion: citation.factVersion, governanceState: 'governed_current', citation,
    };
    base.found = true; base.answerType = 'governed_fact'; base.governanceState = conflictState === 'blocked' ? 'conflict_blocked' : 'governed_current';
    base.confidence = confidence; base.facts = [fact]; base.citations = [citation];
    base.evidence = [{ fieldKey, quote: citation.evidenceQuote, location: citation.evidenceLocation, sourceName: citation.sourceName }];
    base.entityKind = fact.entityKind === 'accessory_fact' ? 'accessory' : 'device';
    if (conflictState === 'blocked') { base.answerType = 'blocked_by_conflict'; base.confidence = 'blocked'; base.recommendedHumanAction = 'resolve_blocking_conflict'; }
    if (integrityState === 'warning') base.warnings.push('provenance_integrity_warning_present');
    base.generatedFrom = ['current_provenance', 'field_registry', ...(conflictState !== 'none' ? ['conflict_center' as const] : [])];
    return this.compose(base);
  }

  // legacy presence WITHOUT exposing values as facts — delegated to the governed numeric read model
  private legacyPresence(profileId: string, fieldKey: string): { present: boolean; ambiguous: boolean } {
    if (fieldKey !== 'min_wattage' && fieldKey !== 'charging_watts') {
      const dk = this.explorer.getDeviceKnowledge360({ profileId });
      const present = dk.accessoryDestinationRows.some((r) => r.requirementKey === fieldKey && !r.provenanceBacked);
      return { present, ambiguous: false };
    }
    const cls = this.numericSemantic.getNumericSemanticClassification({ profileId, fieldKey: 'min_wattage' });
    const groups = (cls as { groups?: unknown[] }).groups ?? [];
    return { present: groups.length > 0, ambiguous: groups.length > 1 };
  }
  private matchMethodFor(profileId: string, fieldKey: string): string | null {
    const chain = this.explorer.getFactProvenanceChain({ entityId: profileId, fieldKey }).chain as Row[];
    const current = chain.find((r) => Number(r.isCurrent) === 1);
    return current ? str(current.matchMethod) : null;
  }

  // ============================================================ charging wattage — deliberately ungoverned/ambiguous
  private answerChargingWattage(identity: { profileId: string; deviceModelId: string | null }, details: boolean): GovernedKnowledgeAnswer {
    // charging_watts has no governed provenance; the legacy min_wattage domain is semantically ambiguous with NO winner
    const govField = this.answerGovernedField(identity, 'charging_watts', 'charging_wattage', details);
    if (govField.found) return govField;   // if it ever becomes governed, answer it normally
    const openReqs = this.openEvidenceRequests(identity.profileId, 'min_wattage');
    const cls = this.numericSemantic.getNumericSemanticClassification({ profileId: identity.profileId, fieldKey: 'min_wattage' });
    const groups = ((cls as { groups?: Array<{ group?: string }> }).groups ?? []).map((g) => g.group).filter(Boolean) as string[];
    const base = this.emptyAnswer('charging_wattage', identity.profileId, identity.deviceModelId);
    base.profileId = identity.profileId; base.entityId = identity.profileId; base.deviceModelId = identity.deviceModelId; base.details = details;
    base.found = false; base.answerType = openReqs.length > 0 ? 'blocked_by_missing_evidence' : 'missing_fact';
    base.governanceState = 'missing_evidence'; base.confidence = 'unavailable';
    base.missingFields = ['charging_watts']; base.blockers = ['semantic_ambiguity', 'no_governed_charging_wattage'];
    base.warnings = [AMBIGUOUS_WATTAGE_WARNING]; base.legacyValuesPresent = groups.length > 0;
    base.openEvidenceRequests = openReqs;
    base.recommendedHumanAction = 'attach_independent_wattage_evidence_and_disambiguate_semantics';
    base.generatedFrom = ['current_provenance', 'field_registry', 'evidence_requests', 'conflict_center'];
    base.integrityState = this.integrityStateFor(identity.profileId);
    return this.compose(base);
  }

  // ============================================================ explain a fact's SOURCE (citation)
  explainFactSource(input: AssistantQuestionInput): GovernedKnowledgeAnswer {
    const details = input.details === true;
    const identity = this.resolveIdentity(input);
    const fieldKey = this.resolveFieldKey(input.fieldKey);
    if (!identity || !fieldKey || !FIELD_CATALOG.has(fieldKey)) {
      const e = this.emptyAnswer('fact_source', identity?.profileId ?? null, identity?.deviceModelId ?? null);
      e.clarificationNeeded = !fieldKey; e.blockers = [!identity ? 'device_not_found' : 'unknown_or_ambiguous_field']; e.details = details;
      return this.compose(e);
    }
    const ans = this.answerGovernedField(identity, fieldKey, 'fact_source', details);
    if (ans.found) { ans.answerType = 'source_explanation'; return this.compose(ans); }
    return ans;   // missing/blocked already composed
  }

  // ============================================================ explain a fact's GOVERNANCE state
  explainFactGovernance(input: AssistantQuestionInput): GovernedKnowledgeAnswer {
    const details = input.details === true;
    const identity = this.resolveIdentity(input);
    const fieldKey = this.resolveFieldKey(input.fieldKey);
    if (!identity || !fieldKey || !FIELD_CATALOG.has(fieldKey)) {
      const e = this.emptyAnswer('fact_governance', identity?.profileId ?? null, identity?.deviceModelId ?? null);
      e.clarificationNeeded = !fieldKey; e.blockers = [!identity ? 'device_not_found' : 'unknown_or_ambiguous_field']; e.details = details;
      return this.compose(e);
    }
    return this.answerGovernedField(identity, fieldKey, 'fact_governance', details);
  }

  // ============================================================ coverage / missing knowledge
  listMissingKnowledge(input: AssistantQuestionInput): GovernedKnowledgeAnswer {
    const details = input.details === true;
    const identity = this.resolveIdentity(input);
    const base = this.emptyAnswer('missing_knowledge', identity?.profileId ?? null, identity?.deviceModelId ?? null);
    base.details = details;
    if (!identity) { base.blockers = ['device_not_found']; return this.compose(base); }
    base.profileId = identity.profileId; base.entityId = identity.profileId; base.deviceModelId = identity.deviceModelId;
    const publishable = [...PUBLISHABLE_FIELDS.keys()];
    const governed: string[] = []; const missing: string[] = [];
    for (const fk of publishable) { (this.governedCitation(identity.profileId, fk) ? governed : missing).push(fk); }
    const openReqs = this.openEvidenceRequests(identity.profileId);
    base.found = governed.length > 0; base.answerType = 'coverage_summary'; base.governanceState = 'governed_current';
    base.confidence = governed.length ? 'governed' : 'unavailable';
    base.missingFields = missing; base.openEvidenceRequests = openReqs;
    base.integrityState = this.integrityStateFor(identity.profileId);
    base.warnings = openReqs.length ? ['open_evidence_requests_pending'] : [];
    base.generatedFrom = ['current_provenance', 'field_registry', 'evidence_requests'];
    base.recommendedHumanAction = missing.length ? 'govern_missing_fields_via_evidence' : null;
    // stash a small coverage summary in facts-free structured form via blockers-free channel: encode counts in answerText
    (base as GovernedKnowledgeAnswer & { coverage?: unknown }).coverage = { publishable: publishable.length, governed: governed.length, missing: missing.length, governedFields: governed };
    return this.compose(base);
  }

  // ============================================================ conflict summary
  summarizeDeviceConflicts(input: AssistantQuestionInput): GovernedKnowledgeAnswer {
    const details = input.details === true;
    const identity = this.resolveIdentity(input);
    const base = this.emptyAnswer('device_conflicts', identity?.profileId ?? null, identity?.deviceModelId ?? null);
    base.details = details;
    if (!identity) { base.blockers = ['device_not_found']; return this.compose(base); }
    base.profileId = identity.profileId; base.entityId = identity.profileId; base.deviceModelId = identity.deviceModelId;
    const summary = this.conflicts.getConflictSummary({ profileId: identity.profileId });
    const list = this.conflicts.listUnifiedConflicts({ profileId: identity.profileId });
    const conflicts = list.conflicts;
    const open = conflicts.filter((c) => String(c.status) !== 'resolved' && String(c.status) !== 'historical');
    base.found = open.length > 0; base.answerType = 'conflict_summary';
    base.conflictState = open.some((c) => String(c.severity) === 'critical' || String(c.severity) === 'blocked') ? 'blocked' : open.length ? 'open' : 'none';
    base.governanceState = base.conflictState === 'blocked' ? 'conflict_blocked' : 'governed_current';
    base.confidence = base.conflictState === 'blocked' ? 'blocked' : open.length ? 'governed' : 'unavailable';
    base.openEvidenceRequests = this.openEvidenceRequests(identity.profileId);
    base.warnings = summary.circularEvidenceCount > 0 ? ['circular_evidence_present'] : [];
    base.generatedFrom = ['conflict_center', 'evidence_requests'];
    base.recommendedHumanAction = open.length ? 'review_conflicts_in_conflict_center' : null;
    (base as GovernedKnowledgeAnswer & { conflictSummary?: unknown }).conflictSummary = { total: summary.total, blocked: summary.blocked, critical: summary.critical, byFamily: summary.byFamily, missingEvidenceCount: summary.missingEvidenceCount, circularEvidenceCount: summary.circularEvidenceCount };
    return this.compose(base);
  }

  // ============================================================ provenance history answer
  getFactHistoryAnswer(input: AssistantQuestionInput): GovernedKnowledgeAnswer {
    const details = input.details === true;
    const identity = this.resolveIdentity(input);
    const fieldKey = this.resolveFieldKey(input.fieldKey);
    if (!identity || !fieldKey || !FIELD_CATALOG.has(fieldKey)) {
      const e = this.emptyAnswer('fact_history', identity?.profileId ?? null, identity?.deviceModelId ?? null);
      e.clarificationNeeded = !fieldKey; e.blockers = [!identity ? 'device_not_found' : 'unknown_or_ambiguous_field']; e.details = details;
      return this.compose(e);
    }
    const base = this.emptyAnswer('fact_history', identity.profileId, identity.deviceModelId);
    base.profileId = identity.profileId; base.entityId = identity.profileId; base.deviceModelId = identity.deviceModelId; base.details = details;
    const chain = this.explorer.getFactProvenanceChain({ entityId: identity.profileId, fieldKey }).chain as Row[];
    if (chain.length === 0) {
      base.found = false; base.answerType = 'missing_fact'; base.governanceState = 'missing_evidence'; base.confidence = 'unavailable'; base.missingFields = [fieldKey];
      base.generatedFrom = ['provenance_timeline']; base.recommendedHumanAction = 'raise_evidence_request';
      return this.compose(base);
    }
    const current = chain.find((r) => Number(r.isCurrent) === 1);
    const citation = this.governedCitation(identity.profileId, fieldKey);
    base.found = !!current; base.answerType = 'provenance_history'; base.governanceState = 'governed_current'; base.confidence = current ? 'governed' : 'unavailable';
    if (citation) { base.citations = [citation]; base.evidence = [{ fieldKey, quote: citation.evidenceQuote, location: citation.evidenceLocation, sourceName: citation.sourceName }]; }
    base.warnings = ['effective_time_derived_from_approved_at'];   // MKI-16H: effective dates are derived, not asserted
    base.generatedFrom = ['provenance_timeline'];
    (base as GovernedKnowledgeAnswer & { history?: unknown }).history = {
      chainLength: chain.length, currentVersion: current ? Number(current.factVersion) : null,
      versions: chain.map((r) => ({ factVersion: Number(r.factVersion), isCurrent: Number(r.isCurrent) === 1, value: str(r.valueNorm) ?? str(r.valueRaw), sourceName: str(r.sourceName), approvedAt: str(r.approvedAt), supersededBy: str(r.supersededBy) })),
    };
    return this.compose(base);
  }

  // ============================================================ accessory compatibility
  assessAccessoryCompatibility(input: AssistantQuestionInput): CompatibilityAssessment {
    const identity = this.resolveIdentity(input);
    const ref = input.accessoryReference ?? {};
    const kind = str(ref.kind) ?? 'accessory';
    const out: CompatibilityAssessment = { itemKind: kind, deviceId: identity?.profileId ?? null, accessoryReference: ref as Record<string, unknown>, result: 'unknown', supportingFacts: [], missingFacts: [], blockers: [], warnings: [], confidence: 'unavailable', humanReviewRequired: false, answerText: '', readOnly: true };
    if (!identity) { out.blockers.push('device_not_found'); out.answerText = 'لا يمكن تقييم التوافق: الجهاز غير معروف.'; return out; }
    const integrityState = this.integrityStateFor(identity.profileId);
    // connector match (governed connector_type only)
    const connectorCitation = this.governedCitation(identity.profileId, 'connector_type');
    const wantsConnector = ['charger', 'cable', 'power_bank', 'earphones'].includes(kind);
    const wantsWattage = ['charger', 'power_bank'].includes(kind) && ref.wattage != null;
    if (wantsConnector && str(ref.connector)) {
      const spec = getPublishableFieldSpec('connector_type');
      const wanted = spec?.normalize(String(ref.connector))?.value ?? null;
      if (!connectorCitation) { out.missingFacts.push('connector_type'); out.blockers.push('connector_ungoverned'); }
      else if (wanted && connectorCitation.canonicalValue && wanted !== connectorCitation.canonicalValue) {
        out.result = 'incompatible'; out.confidence = 'governed'; out.blockers.push('connector_mismatch');
        out.supportingFacts.push(this.toGovernedFact('connector_type', connectorCitation, identity.profileId));
        out.answerText = `غير متوافق: موصل الجهاز المحكوم هو ${connectorCitation.displayValue} ويختلف عن موصل الملحق.`;
        return out;
      } else if (connectorCitation) {
        out.supportingFacts.push(this.toGovernedFact('connector_type', connectorCitation, identity.profileId));
      }
    }
    // wattage adequacy is ungoverned in this phase — cannot confirm
    if (wantsWattage) { out.missingFacts.push('charging_watts'); out.blockers.push('charging_wattage_ungoverned'); out.warnings.push(AMBIGUOUS_WATTAGE_WARNING); }
    if (['case', 'screen_protector', 'camera_lens_protector'].includes(kind)) {
      const famField = kind === 'case' ? 'case_fit_family' : kind === 'screen_protector' ? 'screen_fit_family' : 'lens_fit_family';
      const famCitation = this.governedCitation(identity.profileId, famField);
      if (famCitation) out.supportingFacts.push(this.toGovernedFact(famField, famCitation, identity.profileId));
      else { out.missingFacts.push(famField); out.blockers.push('fit_family_ungoverned'); }
    }
    // decide
    if (integrityState === 'critical') { out.result = 'blocked'; out.confidence = 'blocked'; out.blockers.push('integrity_blocked'); }
    else if (out.blockers.length === 0 && out.supportingFacts.length > 0) { out.result = 'confirmed'; out.confidence = out.supportingFacts.every((f) => f.citation.sourceTier === 'T0') ? 'verified' : 'governed'; }
    else { out.result = 'unknown'; out.confidence = 'unavailable'; out.humanReviewRequired = true; }
    // compose Arabic
    const supp = out.supportingFacts.map((f) => `${f.fieldLabelAr}: ${f.displayValue}`).join('، ');
    if (out.result === 'confirmed') out.answerText = `توافق مؤكد بناءً على الحقائق المحكومة (${supp}).`;
    else if (out.result === 'blocked') out.answerText = 'التقييم محجوب بسبب مشكلة في سلامة الحوكمة.';
    else out.answerText = `لا يمكن تأكيد التوافق: ${supp ? `المؤكَّد حاليًا (${supp})؛ ` : ''}الحقائق المطلوبة غير محكومة${out.missingFacts.length ? ` (${out.missingFacts.map(LABEL).join('، ')})` : ''}. يلزم مراجعة بشرية.`;
    return out;
  }
  private toGovernedFact(fieldKey: string, citation: Citation, profileId: string): GovernedFact {
    const spec = FIELD_CATALOG.get(fieldKey)!;
    void profileId;
    return { fieldKey, fieldLabelAr: spec.labelAr, entityKind: spec.group === 'accessories' || fieldKey === 'connector_type' ? 'accessory_fact' : 'device_profile', canonicalValue: citation.canonicalValue, displayValue: citation.displayValue, unit: spec.unit, factVersion: citation.factVersion, governanceState: 'governed_current', citation };
  }

  // ============================================================ acquisition blocker explanation
  explainAcquisitionBlocker(input: AssistantQuestionInput): GovernedKnowledgeAnswer {
    const details = input.details === true;
    const base = this.emptyAnswer('acquisition_blocker', null, null); base.details = details;
    const fileId = str(input.fileId);
    if (fileId) {
      const prev = this.acquisition.previewKnowledgeAcquisition({ fileId });
      if (!prev.found || !prev.preview) { base.blockers = ['file_not_found_in_allowlist']; base.answerType = 'unsupported_question'; return this.compose(base); }
      const p = prev.preview as Row;
      base.found = true; base.answerType = 'source_explanation'; base.governanceState = 'legacy_unproven'; base.confidence = 'blocked';
      base.blockers = (p.blockers as string[]) ?? []; base.warnings = (p.warnings as string[]) ?? [];
      base.generatedFrom = ['acquisition_readiness'];
      base.recommendedHumanAction = 'do_not_import_use_independent_evidence';
      (base as GovernedKnowledgeAnswer & { acquisition?: unknown }).acquisition = { fileName: (p.file as Row)?.fileName, decision: p.decision, sourceTier: (p.sourceAssessment as Row)?.proposedTrustTier, circular: (p.circularEvidenceAssessment as Row)?.circular };
      return this.compose(base);
    }
    // no fileId -> summarize matches
    const matches = this.acquisition.getEvidenceRequestFileMatches();
    base.found = true; base.answerType = 'coverage_summary'; base.governanceState = 'legacy_unproven'; base.confidence = 'unavailable';
    base.generatedFrom = ['acquisition_readiness', 'evidence_requests'];
    (base as GovernedKnowledgeAnswer & { acquisition?: unknown }).acquisition = { requestMatches: (matches.matches as Row[]).map((m) => ({ requestId: m.requestId, recommendation: m.recommendation })) };
    base.recommendedHumanAction = 'no_independent_candidate_available';
    return this.compose(base);
  }

  // ============================================================ dispatcher
  answerDeviceKnowledgeQuestion(input: AssistantQuestionInput): GovernedKnowledgeAnswer {
    const qt = str(input.questionType) as QuestionType | null;
    const details = input.details === true;
    if (!qt || !(QUESTION_TYPES as readonly string[]).includes(qt)) {
      const identity = this.resolveIdentity(input);
      const e = this.emptyAnswer('unknown', identity?.profileId ?? null, identity?.deviceModelId ?? null);
      e.details = details; e.answerType = 'unsupported_question'; e.governanceState = 'unsupported'; e.blockers = ['unsupported_question_type'];
      return this.compose(e);
    }
    switch (qt) {
      case 'battery_capacity': return this.answerFieldQuestion({ ...input, fieldKey: 'battery_mah' });
      case 'connector_type': return this.answerFieldQuestion({ ...input, fieldKey: 'connector_type' });
      case 'charging_wattage': { const id = this.resolveIdentity(input); return id ? this.answerChargingWattage(id, details) : this.answerFieldQuestion({ ...input, fieldKey: 'charging_watts' }); }
      case 'device_field': return this.answerFieldQuestion(input);
      case 'fact_source': return this.explainFactSource(input);
      case 'fact_governance': return this.explainFactGovernance(input);
      case 'missing_knowledge': return this.listMissingKnowledge(input);
      case 'device_conflicts': return this.summarizeDeviceConflicts(input);
      case 'fact_history': return this.getFactHistoryAnswer(input);
      case 'acquisition_blocker': return this.explainAcquisitionBlocker(input);
      case 'accessory_compatibility': {
        // compatibility returns its own shape; wrap a thin GovernedKnowledgeAnswer that points at it
        const id = this.resolveIdentity(input);
        const e = this.emptyAnswer('accessory_compatibility', id?.profileId ?? null, id?.deviceModelId ?? null);
        e.details = details; e.answerType = 'compatibility_assessment'; e.governanceState = id ? 'governed_current' : 'unsupported';
        e.blockers = id ? [] : ['device_not_found'];
        (e as GovernedKnowledgeAnswer & { compatibility?: unknown }).compatibility = this.assessAccessoryCompatibility(input);
        e.answerText = ((e as GovernedKnowledgeAnswer & { compatibility?: CompatibilityAssessment }).compatibility)?.answerText ?? '';
        return e;
      }
      default: { const e = this.emptyAnswer('unknown', null, null); e.details = details; return e; }
    }
  }

  // ============================================================ deterministic Arabic composer
  private compose(a: GovernedKnowledgeAnswer): GovernedKnowledgeAnswer {
    if (a.answerText && a.answerType !== 'governed_fact' && a.answerType !== 'source_explanation') return a; // pre-composed (e.g. dispatcher-set)
    const lines: string[] = [];
    const acquisition = (a as GovernedKnowledgeAnswer & { acquisition?: { fileName?: string; decision?: string; sourceTier?: string; circular?: boolean; requestMatches?: unknown[] } }).acquisition;
    const fact = a.facts[0];
    if (acquisition) {
      if (acquisition.fileName) {
        lines.push(`الملف «${acquisition.fileName}» غير صالح كدليل مستقل للإدخال المحكوم (القرار: ${acquisition.decision}).`);
        if (acquisition.circular) lines.push('السبب: الملف هو أصل القيم القديمة نفسها (دليل دائري).');
        else lines.push(`السبب: مصدر من طبقة ${acquisition.sourceTier} غير كافٍ كدليل مستقل، ولا يُرفع تلقائيًا.`);
        lines.push('لا يُنفَّذ أي استيراد.');
      } else {
        const n = acquisition.requestMatches?.length ?? 0;
        lines.push(`لا يوجد ملف محلي صالح كدليل مستقل حاليًا (طلبات مطابَقة: ${n}، جميعها محجوبة).`);
      }
    } else if (a.answerType === 'unsupported_question') {
      lines.push(a.clarificationNeeded ? 'يلزم توضيح: الحقل المقصود غير محدد بدقة.' : 'هذا السؤال غير مدعوم ضمن الحقائق المحكومة.');
    } else if ((a.answerType === 'governed_fact' || a.answerType === 'source_explanation') && fact) {
      lines.push(`${fact.fieldLabelAr}: ${fact.displayValue}.`);
      lines.push('الحالة: حقيقة محكومة حالية (نسخة ' + fact.factVersion + ').');
      if (fact.citation.sourceName) lines.push(`المصدر: ${fact.citation.sourceName}${fact.citation.sourceTier ? ` (${fact.citation.sourceTier})` : ''}.`);
      if (fact.citation.evidenceQuote) lines.push(`الدليل: «${fact.citation.evidenceQuote}».`);
    } else if (a.answerType === 'missing_fact' || a.answerType === 'blocked_by_missing_evidence') {
      lines.push('لا توجد حاليًا حقيقة محكومة ومثبتة لهذا الحقل.');
      if (a.openEvidenceRequests.length) lines.push(`عدد طلبات الدليل المفتوحة: ${a.openEvidenceRequests.length}.`);
      if (a.legacyValuesPresent) lines.push('توجد قيم قديمة غير محكومة لا يمكن اعتمادها كإجابة.');
      if (a.warnings.includes(AMBIGUOUS_WATTAGE_WARNING)) lines.push('القيم الرقمية القديمة تحمل معانيَ مختلفة، لذلك لا يمكن اعتماد رقم واحد.');
    } else if (a.answerType === 'blocked_by_conflict') {
      lines.push('الحقل محجوب بسبب تعارض حرج يتطلب مراجعة بشرية.');
    } else if (a.answerType === 'conflict_summary') {
      const cs = (a as GovernedKnowledgeAnswer & { conflictSummary?: { total: number; blocked: number; circularEvidenceCount: number } }).conflictSummary;
      lines.push(a.found ? `توجد تعارضات مفتوحة (إجمالي: ${cs?.total ?? 0}، محجوبة: ${cs?.blocked ?? 0}).` : 'لا توجد تعارضات مفتوحة على هذا الجهاز.');
      if ((cs?.circularEvidenceCount ?? 0) > 0) lines.push('يوجد دليل دائري لا يصلح كإثبات مستقل.');
    } else if (a.answerType === 'coverage_summary') {
      const cov = (a as GovernedKnowledgeAnswer & { coverage?: { governed: number; publishable: number; missing: number } }).coverage;
      if (cov) lines.push(`الحقول المحكومة: ${cov.governed} من ${cov.publishable}؛ الحقول الناقصة: ${cov.missing}.`);
      else lines.push('ملخص التغطية غير متاح.');
      if (a.openEvidenceRequests.length) lines.push(`طلبات دليل مفتوحة: ${a.openEvidenceRequests.length}.`);
    } else if (a.answerType === 'provenance_history') {
      const h = (a as GovernedKnowledgeAnswer & { history?: { chainLength: number; currentVersion: number | null } }).history;
      if ((h?.chainLength ?? 0) <= 1) lines.push('هذه هي النسخة الحالية الأولى ولا توجد نسخة سابقة.');
      else lines.push(`النسخة الحالية رقم ${h?.currentVersion}، وعدد النسخ في السجل ${h?.chainLength}.`);
      lines.push('ملاحظة: التاريخ الفعّال مستنتج من تاريخ الاعتماد.');
    }
    if (a.recommendedHumanAction && a.details) lines.push(`الإجراء المقترح: ${a.recommendedHumanAction}.`);
    a.answerText = lines.join(' ');
    return a;
  }
}
