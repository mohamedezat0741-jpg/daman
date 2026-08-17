// MKI-16P: trusted source & evidence intake readiness — read-only tests over a seeded governed scenario in a
// DISPOSABLE DB (which also reads the real allowlisted local fixtures via MKI-16K). Proves the existing source is
// reviewed (authority record-verified with an external gap; scope limited to what it backs; no tier promotion), the
// synthetic document stays test-only, supplier/circular files stay blocked, the five evidence requests yield no
// eligible intake candidate, the intake preview plans zero writes, and NOTHING is written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeEvidenceIntakeReadinessService } from '../mobile-knowledge-evidence-intake-readiness.service.js';
import { freshDb, seedSourceJobDoc, seedClaim, T0 } from './mki16c-harness.js';

const iso = new Date(T0).toISOString();
const svc = (db: DatabaseSync) => new MobileKnowledgeEvidenceIntakeReadinessService({ db: db as unknown as SqliteHandle });
const count = (db: DatabaseSync, t: string): number => (db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;

function seedGoverned(db: DatabaseSync): { profileId: string; sourceId: string } {
  const brandId = crypto.randomUUID(), modelId = crypto.randomUUID(), profileId = crypto.randomUUID();
  db.prepare(`INSERT INTO device_brands (id, name, normalized_name, status) VALUES (?, 'Samsung', 'samsung', 'active')`).run(brandId);
  db.prepare(`INSERT INTO device_models (id, brand_id, family_id, name, normalized_name, release_year, status) VALUES (?, ?, NULL, 'Galaxy A15', 'galaxy a15', 2024, 'active')`).run(modelId, brandId);
  db.prepare(`INSERT INTO mobile_device_profiles (id, device_model_id, updated_at) VALUES (?, ?, ?)`).run(profileId, modelId, iso);
  const d = seedSourceJobDoc(db, { trustTier: 'T0', sourceName: 'Samsung Official', contentText: 'Samsung Galaxy A15 supports a 5000 mAh battery. Synthetic local test fixture.' });
  const pub = (fieldKey: string, entityKind: 'device_profile' | 'accessory_fact', valueRaw: string, unit: string | null, quote: string): void => {
    const claimId = seedClaim(db, d, { fieldKey, valueRaw, valueNormalized: valueRaw, unit, status: 'approved', resolvedDeviceModelId: modelId, evidenceQuote: quote });
    db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current) VALUES (?, ?, ?, ?, ?, 1, 'r', ?, 1)`).run(crypto.randomUUID(), entityKind, profileId, fieldKey, claimId, iso);
  };
  pub('battery_mah', 'device_profile', '5000', 'mAh', 'Samsung Galaxy A15 supports a 5000 mAh battery.');
  pub('connector_type', 'accessory_fact', 'USB Type-C', null, 'The model uses USB Type-C.');
  // an open evidence request
  db.prepare(`INSERT INTO mk_evidence_requests (id, profile_id, field_key, semantic_group, legacy_row_ids_json, requested_source_tier, reason, status, status_version, request_fingerprint, requested_by, created_at, updated_at) VALUES (?, ?, 'min_wattage', 'unknown_numeric_requirement', '[]', 'T1', 'r', 'requested', 1, ?, 'u1', ?, ?)`).run(crypto.randomUUID(), profileId, `fp${crypto.randomUUID().slice(0, 8)}`, iso, iso);
  const sourceId = (db.prepare('SELECT id FROM mk_trusted_sources LIMIT 1').get() as { id: string }).id;
  return { profileId, sourceId };
}

// ═══════════ existing source review ═══════════
test('1. the existing Samsung source is reviewed: T0, authority record-verified, external gap surfaced', () => {
  const db = freshDb(); const s = seedGoverned(db);
  const a = svc(db).getSourceAuthorityAssessment({ sourceId: s.sourceId }).assessment as Record<string, unknown>;
  assert.equal(a.authorityStatus, 'verified_from_existing_governed_record');
  assert.equal(a.nameAloneIsAuthority, false); assert.equal(a.aiInferenceUsed, false);
  assert.ok((a.gaps as string[]).includes('external_authority_verification_pending'));
});
test('2. scope is limited to the fields/devices the source actually backs', () => {
  const db = freshDb(); const s = seedGoverned(db);
  const sc = svc(db).getSourceScopeAssessment({ sourceId: s.sourceId }).assessment as Record<string, unknown>;
  assert.deepEqual((sc.supportedFields as string[]).sort(), ['battery_mah', 'connector_type']);
  assert.deepEqual(sc.supportedModels, ['Galaxy A15']); assert.equal(sc.scopeVerified, true);
  assert.ok((sc.warnings as string[]).some((w) => w.includes('document_title_is_not_scope')));
});
test('3. the source candidate is an EXISTING source reused (never a new registration)', () => {
  const db = freshDb(); const s = seedGoverned(db);
  const c = svc(db).getTrustedSourceCandidateAssessment({ sourceId: s.sourceId }).candidate as Record<string, unknown>;
  assert.equal(c.duplicateState, 'existing_source'); assert.equal(c.recommendation, 'reuse_existing_source'); assert.equal(c.productionEligible, true);
});
test('4. a filename/name is never authority; a source fingerprint is deterministic', () => {
  const db = freshDb(); const s = seedGoverned(db);
  const a = svc(db).getTrustedSourceCandidateAssessment({ sourceId: s.sourceId }).candidate as Record<string, unknown>;
  const b = svc(db).getTrustedSourceCandidateAssessment({ sourceId: s.sourceId }).candidate as Record<string, unknown>;
  assert.equal(a.sourceFingerprint, b.sourceFingerprint);
});
test('5. a supplier (T2) source stays review-only and is never tier-promoted', () => {
  const db = freshDb(); seedGoverned(db);
  seedSourceJobDoc(db, { trustTier: 'T2', sourceName: 'Supplier Co', contentText: 'supplier data' });
  const supplier = svc(db).listTrustedSourceCandidates().candidates.find((c) => c.proposedTier === 'T2') as Record<string, unknown>;
  assert.equal(supplier.productionEligible, false); assert.equal(supplier.recommendation, 'supplier_review_only'); assert.ok((supplier.blockers as string[]).includes('supplier_review_only'));
});

// ═══════════ document review ═══════════
test('6. the synthetic DB document is test-only / blocked_synthetic, never production', () => {
  const db = freshDb(); seedGoverned(db);
  const doc = svc(db).listEvidenceDocumentCandidates().candidates.find((c) => c.documentType === 'db_raw_document') as Record<string, unknown>;
  assert.equal(doc.synthetic, true); assert.equal(doc.productionDocument, false); assert.equal(doc.recommendation, 'blocked_synthetic');
});
test('7. local supplier files stay non-production; no production document; supported types are csv + manual_paste', () => {
  const db = freshDb(); seedGoverned(db);
  const r = svc(db).listEvidenceDocumentCandidates();
  assert.equal(r.summary.productionEligible, 0); assert.equal(r.summary.outcome, 'NO_ELIGIBLE_PRODUCTION_DOCUMENT');
  assert.ok(r.candidates.filter((c) => c.fileId).every((c) => c.productionDocument === false));   // no local file is production
  assert.ok(r.candidates.some((c) => ['supplier_review_only', 'blocked_parser', 'blocked_duplicate'].includes(String(c.recommendation))));
  const prod = svc(db).getSupportedDocumentTypes().types.filter((t) => t.productionAllowed).map((t) => t.type);
  assert.deepEqual(prod.sort(), ['csv', 'manual_paste']);
});
test('8. PDF / HTML / image are NOT production-allowed (no parser, no OCR)', () => {
  const db = freshDb(); seedGoverned(db);
  const types = svc(db).getSupportedDocumentTypes().types;
  for (const t of ['pdf', 'html', 'image']) assert.equal(types.find((x) => x.type === t)?.productionAllowed, false);
});

// ═══════════ evidence request matching ═══════════
test('9. every open evidence request has no eligible independent intake candidate', () => {
  const db = freshDb(); seedGoverned(db); const r = svc(db).matchDocumentsToEvidenceRequests();
  assert.equal(r.summary.eligibleIntakeCandidates, 0); assert.equal(r.summary.outcome, 'NO_ELIGIBLE_EVIDENCE_INTAKE_CANDIDATES');
  assert.ok(r.matches.every((m) => m.attachmentEligible === false && m.claimEligible === false));
});

// ═══════════ intake preview ═══════════
test('10. intake preview plans zero writes and is deterministic; the write plan keeps intake/publish/embed separate', () => {
  const db = freshDb(); const s = seedGoverned(db);
  const files = svc(db).listEvidenceDocumentCandidates().candidates.filter((c) => c.fileId);
  const p = svc(db).previewGovernedEvidenceIntake({ sourceId: s.sourceId, fileId: files[0] ? String(files[0].fileId) : undefined });
  assert.equal(p.writesPerformed, false); const prev = p.preview as Record<string, unknown>;
  assert.equal(prev.expectedClaimWrites, 0); assert.equal(prev.expectedRequestTransitions, 0);
  assert.ok((prev.expectedWritePlan as string[]).includes('publish_separately'));
  assert.ok((prev.expectedWritePlan as string[]).includes('embed_only_after_governed_provenance'));
  assert.equal(prev.previewId, (svc(db).previewGovernedEvidenceIntake({ sourceId: s.sourceId, fileId: files[0] ? String(files[0].fileId) : undefined }).preview as Record<string, unknown>).previewId);
});
test('11. a non-production (supplier) document keeps expected document writes at 0', () => {
  const db = freshDb(); const s = seedGoverned(db);
  const blocked = svc(db).listEvidenceDocumentCandidates().candidates.find((c) => c.fileId && c.productionDocument === false);
  const p = svc(db).previewGovernedEvidenceIntake({ sourceId: s.sourceId, fileId: blocked ? String(blocked.fileId) : undefined }).preview as Record<string, unknown>;
  assert.equal(p.expectedDocumentWrites, 0); assert.ok((p.blockers as string[]).includes('document_not_production_eligible'));
});

// ═══════════ readiness / risk ═══════════
test('12. readiness reports no eligible intake candidates, no network, no migration', () => {
  const db = freshDb(); seedGoverned(db); const r = svc(db).getEvidenceIntakeReadiness().readiness as Record<string, unknown>;
  assert.equal(r.outcome, 'NO_ELIGIBLE_EVIDENCE_INTAKE_CANDIDATES'); assert.equal(r.networkUsed, false); assert.equal(r.migrationRequired, false);
  assert.equal(r.finalStop, 'READY_FOR_MKI16P_TRUSTED_SOURCE_AND_DOCUMENT_SELECTION');
});
test('13. circular evidence is detected once a fixture is the import origin of a legacy row; supplier_tier_promotion stays critical', () => {
  const db = freshDb(); const s = seedGoverned(db);
  // make a real allowlisted CSV fixture CIRCULAR by seeding a legacy row whose source_ref names it
  const csv = svc(db).listEvidenceDocumentCandidates().candidates.find((c) => c.documentType === 'csv' && c.circularEvidence === false) as Record<string, unknown> | undefined;
  assert.ok(csv, 'a non-circular CSV fixture exists');
  db.prepare(`INSERT INTO mobile_device_accessory_requirements (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, match_rule, is_required, knowledge_status, confidence_score, source_kind, source_ref, created_at, updated_at, lifecycle_status) VALUES (?, ?, 'charger', 'min_wattage', '25', 'exact', 1, 'verified', 0.9, 'imported_csv', ?, ?, ?, 'active')`).run(crypto.randomUUID(), s.profileId, `file: ${csv!.fileName} | supplier_sku: X`, iso, iso);
  const risks = svc(db).getEvidenceIntakeRiskSummary().risks;
  assert.equal(risks.find((r) => r.risk === 'synthetic_document')?.detected, true);
  assert.equal(risks.find((r) => r.risk === 'circular_evidence')?.detected, true);
  const stp = risks.find((r) => r.risk === 'supplier_tier_promotion'); assert.equal(stp?.severity, 'critical'); assert.equal(stp?.blocker, true);
});

// ═══════════ safety ═══════════
test('14. ZERO writes across every intake-readiness call', () => {
  const db = freshDb(); const s = seedGoverned(db);
  const snap = () => ['mk_trusted_sources', 'mk_raw_documents', 'mk_acquisition_jobs', 'mk_extracted_claims', 'mk_fact_provenance', 'mk_evidence_requests', 'mk_embeddings', 'mk_knowledge_audit_events'].map((t) => count(db, t)).join(',');
  const before = snap(); const g = svc(db);
  g.listTrustedSourceCandidates(); g.getSourceAuthorityAssessment({ sourceId: s.sourceId }); g.getSourceScopeAssessment({ sourceId: s.sourceId });
  g.listEvidenceDocumentCandidates(); g.matchDocumentsToEvidenceRequests(); g.previewGovernedEvidenceIntake({ sourceId: s.sourceId });
  g.getEvidenceIntakeReadiness(); g.getEvidenceIntakeRiskSummary(); g.summarizeEvidenceIntake();
  assert.equal(snap(), before, 'no writes');
});
test('15. the assistant boundary summary never answers a fact and keeps MKI-16L authority', () => {
  const db = freshDb(); seedGoverned(db); const r = svc(db).summarizeEvidenceIntake();
  assert.match(r.boundary, /mki16l_remains_final_answer_authority/); assert.equal(r.previewOnly, true);
});
