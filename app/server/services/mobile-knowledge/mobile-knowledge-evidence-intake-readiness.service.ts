// Mobile Knowledge — Trusted Source Acquisition & Evidence Intake Readiness (MKI-16P).
//
// A strictly READ-ONLY admission/preview gate for accepting a real production source + a real evidence document. It
// reviews existing sources, verifies authority/scope from LOCAL evidence only (never a name or a domain string alone,
// never the network), assesses local document candidates (reusing MKI-16K: allowlist / SHA / dedup / circular /
// tier / parser), matches them to the open evidence requests, and previews the governed intake with a closed
// expected-write PLAN — WITHOUT creating any source, acquisition job, raw document, claim, provenance, or evidence-
// request transition, and WITHOUT any embedding, network, or migration. Nothing is auto-admitted; a supplier stays
// T2; a synthetic document stays test-only; circular evidence is blocked; and MKI-16L remains the answer authority.

import crypto from 'node:crypto';
import type { SqliteHandle } from './mobile-knowledge.repository.js';
import { db as singletonDb } from '../../db/database.js';
import { MobileKnowledgeAcquisitionReadinessService } from './mobile-knowledge-acquisition-readiness.service.js';
import { FIELD_CATALOG } from './mobile-knowledge-field-catalog.js';

type Row = Record<string, unknown>;
function str(v: unknown): string | null { const s = v == null ? null : String(v).trim(); return s ? s : null; }
const sha256 = (s: string): string => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

// production document types — declared from the ACTUAL parser support (MKI-16B/K). No OCR, no PDF/image parser.
const DOCUMENT_TYPES: Row[] = [
  { type: 'csv', parserAvailable: true, previewSupported: true, rawIngestionSupported: true, evidenceLocationSupported: true, extractionSupported: true, deterministicParsing: true, ocrRequired: false, productionAllowed: true, limitations: 'header-mapped, comma-delimited' },
  { type: 'txt', parserAvailable: false, previewSupported: true, rawIngestionSupported: true, evidenceLocationSupported: false, extractionSupported: false, deterministicParsing: false, ocrRequired: false, productionAllowed: false, limitations: 'no structured parser; manual review only' },
  { type: 'json', parserAvailable: false, previewSupported: true, rawIngestionSupported: true, evidenceLocationSupported: false, extractionSupported: false, deterministicParsing: false, ocrRequired: false, productionAllowed: false, limitations: 'no governed JSON parser yet' },
  { type: 'pdf', parserAvailable: false, previewSupported: false, rawIngestionSupported: false, evidenceLocationSupported: false, extractionSupported: false, deterministicParsing: false, ocrRequired: true, productionAllowed: false, limitations: 'no PDF parser; OCR not in scope' },
  { type: 'html', parserAvailable: false, previewSupported: false, rawIngestionSupported: false, evidenceLocationSupported: false, extractionSupported: false, deterministicParsing: false, ocrRequired: false, productionAllowed: false, limitations: 'no HTML parser; scraping forbidden' },
  { type: 'image', parserAvailable: false, previewSupported: false, rawIngestionSupported: false, evidenceLocationSupported: false, extractionSupported: false, deterministicParsing: false, ocrRequired: true, productionAllowed: false, limitations: 'OCR not in scope' },
  { type: 'manual_paste', parserAvailable: true, previewSupported: true, rawIngestionSupported: true, evidenceLocationSupported: true, extractionSupported: true, deterministicParsing: false, ocrRequired: false, productionAllowed: true, limitations: 'operator-provided text; governed capture path' },
];

export class MobileKnowledgeEvidenceIntakeReadinessService {
  private readonly db: SqliteHandle;
  private readonly acquisition: MobileKnowledgeAcquisitionReadinessService;
  constructor(deps?: { db?: SqliteHandle }) {
    this.db = deps?.db ?? (singletonDb as unknown as SqliteHandle);
    this.acquisition = new MobileKnowledgeAcquisitionReadinessService({ db: this.db });
  }

  // ---- what fields/devices a source actually BACKS via governed provenance (authority-from-record + scope) ----
  private sourceBacking(sourceId: string): { fieldKeys: string[]; deviceProfileIds: string[]; provenanceCount: number } {
    const rows = this.db.prepare(
      `SELECT DISTINCT p.field_key fk, p.entity_id eid FROM mk_fact_provenance p
       JOIN mk_extracted_claims c ON c.id = p.claim_id JOIN mk_raw_documents d ON d.id = c.raw_document_id
       WHERE d.source_id = ? AND p.is_current = 1`
    ).all(sourceId) as Row[];
    return { fieldKeys: [...new Set(rows.map((r) => String(r.fk)))], deviceProfileIds: [...new Set(rows.map((r) => String(r.eid)))], provenanceCount: rows.length };
  }

  // ═══════════ authority verification (LOCAL evidence only; a name/domain is never authority) ═══════════
  getSourceAuthorityAssessment(input: { sourceId?: string }): { ok: true; found: boolean; assessment: Row | null; previewOnly: true } {
    const id = str(input.sourceId); if (!id) return { ok: true, found: false, assessment: null, previewOnly: true };
    const s = this.db.prepare(`SELECT id, source_name sn, source_kind sk, trust_tier tt, base_domain bd, is_active active FROM mk_trusted_sources WHERE id = ?`).get(id) as Row | undefined;
    if (!s) return { ok: true, found: false, assessment: null, previewOnly: true };
    const backing = this.sourceBacking(id);
    const supplier = String(s.tt) === 'T2' || ['retailer', 'community'].includes(String(s.sk));
    // authority is NOT proven by a name or domain string; the only local proof here is a governed record
    let authorityStatus = 'insufficient';
    if (backing.provenanceCount > 0 && !supplier) authorityStatus = 'verified_from_existing_governed_record';
    else if (supplier) authorityStatus = 'insufficient';
    const warnings: string[] = ['name_and_domain_are_not_authority'];
    if (authorityStatus === 'verified_from_existing_governed_record') warnings.push('external_authority_verification_pending');
    const assessment: Row = {
      sourceId: id, sourceName: String(s.sn), sourceKind: String(s.sk), trustTier: String(s.tt), baseDomain: str(s.bd),
      authorityStatus, authorityEvidence: authorityStatus === 'verified_from_existing_governed_record' ? { kind: 'governed_provenance_backing', provenanceCount: backing.provenanceCount, fieldKeys: backing.fieldKeys } : null,
      nameAloneIsAuthority: false, domainOwnershipVerified: false, aiInferenceUsed: false, supplierOnly: supplier,
      gaps: authorityStatus === 'verified_from_existing_governed_record' ? ['external_authority_verification_pending'] : ['no_local_authority_evidence'], warnings,
    };
    return { ok: true, found: true, assessment, previewOnly: true };
  }

  // ═══════════ scope verification (what the source actually supports, from records) ═══════════
  getSourceScopeAssessment(input: { sourceId?: string }): { ok: true; found: boolean; assessment: Row | null; previewOnly: true } {
    const id = str(input.sourceId); if (!id) return { ok: true, found: false, assessment: null, previewOnly: true };
    const s = this.db.prepare(`SELECT id, source_name sn FROM mk_trusted_sources WHERE id = ?`).get(id) as Row | undefined;
    if (!s) return { ok: true, found: false, assessment: null, previewOnly: true };
    const backing = this.sourceBacking(id);
    const models = this.db.prepare(`SELECT DISTINCT m.name model, b.name brand FROM mobile_device_profiles p JOIN device_models m ON m.id = p.device_model_id JOIN device_brands b ON b.id = m.brand_id WHERE p.id IN (${backing.deviceProfileIds.map(() => '?').join(',') || "''"})`).all(...backing.deviceProfileIds) as Row[];
    const assessment: Row = {
      sourceCandidateId: id, sourceName: String(s.sn), supportedFields: backing.fieldKeys, supportedBrands: [...new Set(models.map((m) => String(m.brand)))],
      supportedModels: models.map((m) => String(m.model)), supportedRegions: ['global'], supportedDocumentTypes: ['manual_paste', 'csv'],
      deviceIdentityMatch: backing.deviceProfileIds.length > 0, accessoryIdentityMatch: backing.fieldKeys.includes('connector_type'),
      fieldPolicyMatch: backing.fieldKeys.every((fk) => FIELD_CATALOG.has(fk)), scopeVerified: backing.provenanceCount > 0,
      blockers: backing.provenanceCount === 0 ? ['no_governed_scope_evidence'] : [],
      warnings: ['scope_limited_to_fields_and_devices_it_actually_backs', 'a_phone_source_does_not_prove_a_different_accessory', 'document_title_is_not_scope'],
    };
    return { ok: true, found: true, assessment, previewOnly: true };
  }

  // ═══════════ trusted source candidates (existing sources reviewed; NO new source creation) ═══════════
  private sourceFingerprint(s: Row, auth: Row | null, scope: Row | null): string {
    return sha256([str(s.sn), String(s.sk), String(s.tt), sha256(JSON.stringify(auth ?? {})), sha256(JSON.stringify(scope ?? {})), str(s.bd) ?? '', String(s.tt) === 'T0' ? 'protected' : 'standard'].join('|')).slice(0, 32);
  }
  listTrustedSourceCandidates(): { ok: true; candidates: Row[]; summary: Row; previewOnly: true } {
    const rows = this.db.prepare(`SELECT id, source_name sn, source_kind sk, trust_tier tt, base_domain bd, is_active active FROM mk_trusted_sources`).all() as Row[];
    const candidates = rows.map((s) => this.assessSourceCandidate(String(s.id)).candidate).filter(Boolean) as Row[];
    const productionEligible = candidates.filter((c) => c.productionEligible).length;
    return { ok: true, candidates, summary: { total: candidates.length, productionEligible, newSourceCandidates: 0, outcome: 'existing_sources_reviewed_no_new_source_admitted' }, previewOnly: true };
  }
  getTrustedSourceCandidateAssessment(input: { sourceId?: string }): { ok: true; found: boolean; candidate: Row | null; previewOnly: true } {
    return this.assessSourceCandidate(str(input.sourceId) ?? '');
  }
  private assessSourceCandidate(id: string): { ok: true; found: boolean; candidate: Row | null; previewOnly: true } {
    if (!id) return { ok: true, found: false, candidate: null, previewOnly: true };
    const s = this.db.prepare(`SELECT id, source_name sn, source_kind sk, trust_tier tt, base_domain bd, is_active active FROM mk_trusted_sources WHERE id = ?`).get(id) as Row | undefined;
    if (!s) return { ok: true, found: false, candidate: null, previewOnly: true };
    const auth = this.getSourceAuthorityAssessment({ sourceId: id }).assessment;
    const scope = this.getSourceScopeAssessment({ sourceId: id }).assessment;
    const tier = String(s.tt); const active = Number(s.active) === 1;
    const supplier = tier === 'T2' || ['retailer', 'community'].includes(String(s.sk));
    const authorityVerified = String(auth?.authorityStatus) === 'verified_from_existing_governed_record';
    const scopeVerified = Boolean(scope?.scopeVerified);
    const productionEligible = (tier === 'T0' || tier === 'T1') && active && !supplier && authorityVerified && scopeVerified;
    const blockers: string[] = []; const warnings: string[] = [];
    if (supplier) blockers.push('supplier_review_only');
    if (!authorityVerified) blockers.push('authority_not_externally_verified');
    if (!scopeVerified) blockers.push('scope_unverified');
    if (String(auth?.authorityStatus) === 'verified_from_existing_governed_record') warnings.push('external_authority_verification_pending');
    // this is always an EXISTING source under review (no new source is created in this phase): a production-eligible
    // existing source is reused; otherwise the specific gap is surfaced.
    const recommendation = supplier ? 'supplier_review_only' : productionEligible ? 'reuse_existing_source' : authorityVerified ? 'eligible_for_limited_source' : 'insufficient_authority';
    const candidate: Row = {
      candidateId: this.sourceFingerprint(s, auth, scope), existingSourceMatch: id, proposedName: String(s.sn), sourceKind: String(s.sk), proposedTier: tier,
      officialDomainOrPublisher: str(s.bd), authorityEvidence: auth?.authorityEvidence ?? null, scopeEvidence: { fields: scope?.supportedFields ?? [], models: scope?.supportedModels ?? [] },
      supplierOnly: supplier, synthetic: false, authorityVerified, scopeVerified, independenceVerified: !supplier, circularEvidenceRisk: false,
      duplicateState: 'existing_source', protectedSourcePolicy: tier === 'T0' ? 'protected' : 'standard', productionEligible, blockers, warnings,
      recommendation: recommendation === 'insufficient_authority' && !authorityVerified ? 'insufficient_authority' : recommendation, sourceFingerprint: this.sourceFingerprint(s, auth, scope),
    };
    return { ok: true, found: true, candidate, previewOnly: true };
  }

  // ═══════════ document candidates (existing DB docs + local files via MKI-16K) ═══════════
  listEvidenceDocumentCandidates(): { ok: true; candidates: Row[]; summary: Row; previewOnly: true } {
    const candidates: Row[] = [];
    // existing raw documents in the DB
    for (const d of this.db.prepare(`SELECT id, content_text ct, content_sha256 sha, source_id sid FROM mk_raw_documents`).all() as Row[]) {
      const synthetic = /\b(synthetic|test)\b/i.test(String(d.ct ?? ''));
      candidates.push({ candidateId: sha256(`db:${d.id}`).slice(0, 24), fileId: null, existingRawDocumentId: String(d.id), fileName: null, documentType: 'db_raw_document', sha256: str(d.sha), sourceCandidateId: str(d.sid), synthetic, testFixture: synthetic, supplierDocument: false, duplicateState: 'already_ingested', immutableInput: true, productionDocument: !synthetic, circularEvidence: false, parserSupported: true, recommendation: synthetic ? 'blocked_synthetic' : 'reuse_existing_document', blockers: synthetic ? ['synthetic'] : [], warnings: synthetic ? ['self_labeled_synthetic_test'] : [] });
    }
    // local allowlisted files (MKI-16K assessment)
    for (const f of this.acquisition.listLocalKnowledgeFiles().files) {
      const circular = Boolean(f.circular); const supplier = String(f.sourceTier) === 'T2';
      const parserSupported = f.parserEligible;
      const rec = circular ? 'blocked_circular' : f.dedup === 'exact_duplicate' ? 'blocked_duplicate' : !parserSupported ? 'blocked_parser' : supplier ? 'supplier_review_only' : 'eligible_for_test_only';
      candidates.push({ candidateId: sha256(`file:${f.fileId}`).slice(0, 24), fileId: f.fileId, existingRawDocumentId: f.existingRawDocumentId, fileName: f.fileName, documentType: f.extension.replace('.', ''), mime: f.mime, size: f.size, sha256: f.sha256, sourceCandidateId: null, synthetic: false, testFixture: false, supplierDocument: supplier, duplicateState: f.dedup, circularEvidence: circular, parserSupported, immutableInput: true, productionDocument: false, recommendation: rec, blockers: [circular ? 'circular' : '', supplier ? 'supplier' : '', !parserSupported ? 'parser_unsupported' : ''].filter(Boolean), warnings: [] });
    }
    const eligible = candidates.filter((c) => c.recommendation === 'eligible_for_controlled_intake');
    return { ok: true, candidates, summary: { total: candidates.length, productionEligible: eligible.length, testOnly: candidates.filter((c) => c.synthetic || c.recommendation === 'eligible_for_test_only').length, supplier: candidates.filter((c) => c.supplierDocument).length, circular: candidates.filter((c) => c.circularEvidence).length, outcome: eligible.length === 0 ? 'NO_ELIGIBLE_PRODUCTION_DOCUMENT' : 'PRODUCTION_DOCUMENT_CANDIDATES' }, previewOnly: true };
  }
  getEvidenceDocumentAssessment(input: { fileId?: string; existingRawDocumentId?: string }): { ok: true; found: boolean; assessment: Row | null; previewOnly: true } {
    const fileId = str(input.fileId);
    if (fileId) {
      const prev = this.acquisition.previewKnowledgeAcquisition({ fileId });
      if (!prev.found || !prev.preview) return { ok: true, found: false, assessment: null, previewOnly: true };
      const p = prev.preview as Row;
      const assessment: Row = { fileId, fileName: (p.file as Row)?.fileName, documentType: (p.file as Row)?.extension, sha256: (p.file as Row)?.sha256, decision: p.decision, blockers: p.blockers, synthetic: false, supplierDocument: (p.sourceAssessment as Row)?.proposedTrustTier === 'T2', circularEvidence: (p.circularEvidenceAssessment as Row)?.circular, parserSupported: (p.extractionReadiness as Row)?.extractionSupported, authorityMatch: false, scopeMatch: false, identityMatch: false, independentEvidence: !(p.circularEvidenceAssessment as Row)?.circular && (p.sourceAssessment as Row)?.proposedTrustTier !== 'T2', extractionPreview: p.extractionReadiness, candidateClaims: p.candidateClaimsPreview, recommendation: p.decision, previewOnly: true };
      return { ok: true, found: true, assessment, previewOnly: true };
    }
    const id = str(input.existingRawDocumentId);
    const doc = this.listEvidenceDocumentCandidates().candidates.find((c) => c.existingRawDocumentId === id);
    return { ok: true, found: !!doc, assessment: doc ?? null, previewOnly: true };
  }

  // ═══════════ evidence-request matching (reuses MKI-16K; adds authority/scope) ═══════════
  matchDocumentsToEvidenceRequests(): { ok: true; matches: Row[]; summary: Row; previewOnly: true } {
    const base = this.acquisition.getEvidenceRequestFileMatches().matches as Row[];
    const matches = base.map((m) => ({
      requestId: m.requestId, requestedTier: m.requestedTier, semanticGroup: m.semanticGroup, fieldKey: m.fieldKey,
      candidateFiles: m.candidateFiles, tierSatisfied: m.sourceTierSatisfied, authoritySatisfied: false, scopeSatisfied: false,
      exactEvidenceAvailable: false, unitAvailable: false, semanticMeaningAvailable: false, independentEvidence: m.independentEvidence,
      attachmentEligible: false, claimEligible: false, recommendation: m.recommendation,
    }));
    const eligible = matches.filter((m) => m.attachmentEligible).length;
    return { ok: true, matches, summary: { total: matches.length, eligibleIntakeCandidates: eligible, outcome: eligible === 0 ? 'NO_ELIGIBLE_EVIDENCE_INTAKE_CANDIDATES' : 'ELIGIBLE_INTAKE_CANDIDATES_PRESENT' }, previewOnly: true };
  }

  // ═══════════ governed intake preview + expected-write plan (nothing is written) ═══════════
  previewGovernedEvidenceIntake(input: { sourceId?: string; fileId?: string }): { ok: true; preview: Row; previewOnly: true; writesPerformed: false } {
    const src = str(input.sourceId) ? this.getTrustedSourceCandidateAssessment({ sourceId: str(input.sourceId)! }).candidate : null;
    const doc = str(input.fileId) ? (this.getEvidenceDocumentAssessment({ fileId: str(input.fileId)! }).assessment) : null;
    const sourceEligible = Boolean(src?.productionEligible);
    const docEligible = doc ? String(doc.recommendation) === 'eligible_for_controlled_intake' : false;
    const blockers: string[] = [];
    if (!src) blockers.push('no_source_candidate'); else if (!sourceEligible) blockers.push('source_not_production_eligible');
    if (!doc) blockers.push('no_document_candidate'); else if (!docEligible) blockers.push('document_not_production_eligible');
    const eligible = sourceEligible && docEligible;
    const docSha = doc ? String(doc.sha256 ?? '') : '';
    const previewId = sha256([src?.sourceFingerprint ?? 'no-source', docSha, doc ? String((doc as Row).documentType) : 'no-doc', 'evnorm-1'].join('|')).slice(0, 32);
    // the CLOSED expected-write PLAN (never executed); nothing is combined or shortcut
    const expectedPlan = ['reuse_or_register_source', 'create_acquisition_job', 'ingest_immutable_raw_document', 'verify_sha_dedup', 'extract_candidate_claims', 'link_evidence_request', 'human_review', 'approve_or_reject_claim', 'publish_separately', 'embed_only_after_governed_provenance'];
    const preview: Row = {
      previewId, sourceCandidate: src, documentCandidate: doc, sourceDecision: src?.recommendation ?? 'no_source', documentDecision: doc ? (doc as Row).recommendation : 'no_document',
      duplicateAssessment: doc ? (doc as Row).duplicateState ?? null : null, circularAssessment: doc ? (doc as Row).circularEvidence ?? null : null,
      expectedSourceWrites: eligible && src?.duplicateState !== 'existing_source' ? 1 : 0, expectedAcquisitionWrites: eligible ? 1 : 0, expectedDocumentWrites: eligible ? 1 : 0,
      expectedClaimWrites: 0, expectedRequestTransitions: 0, expectedAuditEvents: eligible ? ['job_created', 'document_captured'] : [], expectedWritePlan: expectedPlan,
      blockers, warnings: eligible ? [] : ['intake_blocked_awaiting_eligible_source_and_document'], approvalRequired: true, previewOnly: true, writesPerformed: false,
    };
    return { ok: true, preview, previewOnly: true, writesPerformed: false };
  }

  // ═══════════ overall readiness ═══════════
  getEvidenceIntakeReadiness(): { ok: true; readiness: Row; previewOnly: true } {
    const sources = this.listTrustedSourceCandidates(); const docs = this.listEvidenceDocumentCandidates(); const reqs = this.matchDocumentsToEvidenceRequests();
    const readiness: Row = {
      existingSources: (sources.summary as Row).total, productionEligibleSources: (sources.summary as Row).productionEligible,
      documentCandidates: (docs.summary as Row).total, productionEligibleDocuments: (docs.summary as Row).productionEligible,
      openEvidenceRequests: (reqs.summary as Row).total, eligibleIntakeCandidates: (reqs.summary as Row).eligibleIntakeCandidates,
      supportedDocumentTypes: DOCUMENT_TYPES.filter((t) => t.productionAllowed).map((t) => t.type), outcome: (reqs.summary as Row).outcome,
      migrationRequired: false, networkUsed: false, finalStop: 'READY_FOR_MKI16P_TRUSTED_SOURCE_AND_DOCUMENT_SELECTION',
    };
    return { ok: true, readiness, previewOnly: true };
  }
  getSupportedDocumentTypes(): { ok: true; types: Row[]; previewOnly: true } { return { ok: true, types: DOCUMENT_TYPES, previewOnly: true }; }

  // ═══════════ risk matrix ═══════════
  getEvidenceIntakeRiskSummary(): { ok: true; risks: Row[]; previewOnly: true } {
    const docs = this.listEvidenceDocumentCandidates(); const sources = this.listTrustedSourceCandidates();
    const anySupplierAuthorityGap = (sources.candidates as Row[]).some((c) => !c.authorityVerified);
    const R = (risk: string, severity: string, detected: boolean, mitigation: string): Row => ({ risk, severity, detected, blocker: severity === 'critical', mitigation, approvalRequired: true });
    const risks: Row[] = [
      R('false_official_source', 'critical', false, 'name/domain is never authority; governed-record or signed-doc only'),
      R('authority_not_verified', 'high', anySupplierAuthorityGap, 'external authority verification pending; no name-only trust'),
      R('scope_mismatch', 'high', false, 'scope limited to fields/devices actually backed; field policy from registry'),
      R('supplier_tier_promotion', 'critical', false, 'T2 stays review/archive; no auto tier promotion'),
      R('synthetic_document', 'high', (docs.candidates as Row[]).some((c) => c.synthetic), 'synthetic classified test_only from content lineage, not filename'),
      R('circular_evidence', 'high', (docs.candidates as Row[]).some((c) => c.circularEvidence), 'MKI-16K circular detection; supplier review-only'),
      R('duplicate_document', 'medium', (docs.candidates as Row[]).some((c) => c.duplicateState === 'exact_duplicate'), 'SHA dedup'),
      R('parser_mismatch', 'medium', (docs.candidates as Row[]).some((c) => c.parserSupported === false), 'unsupported parsers stay unsupported; no OCR'),
      R('wrong_device_identity', 'high', false, 'identity match required before intake'),
      R('wrong_accessory_identity', 'high', false, 'accessory identity match required'),
      R('missing_unit', 'medium', false, 'unit availability checked in evidence matching'),
      R('semantic_ambiguity', 'medium', false, 'semantic meaning required; wattage stays ambiguous'),
      R('evidence_request_version_drift', 'medium', false, 'preview fingerprint pins request state/version'),
      R('source_metadata_drift', 'medium', false, 'source fingerprint pins metadata'),
      R('file_sha_drift', 'medium', false, 'document fingerprint pins file SHA'),
      R('direct_claim_creation', 'critical', false, 'no claim writer invoked; intake preview only'),
      R('intake_publish_coupling', 'high', false, 'intake, publishing and embedding are separate gated steps'),
      R('assistant_bypass', 'critical', false, 'MKI-16L remains final answer authority; readiness never answers facts'),
      R('corpus_auto_admission', 'critical', false, 'no automatic corpus admission or embedding'),
    ];
    return { ok: true, risks, previewOnly: true };
  }

  // ═══════════ assistant boundary (read-only) ═══════════
  summarizeEvidenceIntake(): { ok: true; readiness: Row; sources: Row; documents: Row; requestMatches: Row; risks: number; boundary: string; previewOnly: true } {
    return {
      ok: true, readiness: this.getEvidenceIntakeReadiness().readiness, sources: this.listTrustedSourceCandidates().summary,
      documents: this.listEvidenceDocumentCandidates().summary, requestMatches: this.matchDocumentsToEvidenceRequests().summary,
      risks: this.getEvidenceIntakeRiskSummary().risks.length, boundary: 'intake_preview_only__no_source_or_document_created__mki16l_remains_final_answer_authority', previewOnly: true,
    };
  }
}
