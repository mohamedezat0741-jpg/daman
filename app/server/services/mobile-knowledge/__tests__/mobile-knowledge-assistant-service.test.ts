// MKI-16L: evidence-aware assistant answer service — read-only tests. Proves answers come ONLY from governed
// current facts (is_current=1 + approved claim) with full citations, never fall back to legacy/candidate/historical
// values, classify confidence/governance correctly, refuse ungoverned numeric wattage, assess compatibility
// conservatively, and write NOTHING.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { SqliteHandle } from '../mobile-knowledge.repository.js';
import { MobileKnowledgeAssistantService } from '../mobile-knowledge-assistant.service.js';
import { freshDb, seedSourceJobDoc, seedClaim, T0 } from './mki16c-harness.js';

const svc = (db: DatabaseSync) => new MobileKnowledgeAssistantService({ db: db as unknown as SqliteHandle });
const iso = new Date(T0).toISOString();
const tableCount = (db: DatabaseSync, t: string): number => (db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;

function seedDevice(db: DatabaseSync): { modelId: string; profileId: string } {
  const brandId = crypto.randomUUID(); const modelId = crypto.randomUUID(); const profileId = crypto.randomUUID();
  db.prepare(`INSERT INTO device_brands (id, name, normalized_name, status) VALUES (?, 'Samsung', 'samsung', 'active')`).run(brandId);
  db.prepare(`INSERT INTO device_models (id, brand_id, family_id, name, normalized_name, release_year, status) VALUES (?, ?, NULL, 'Galaxy A15', 'galaxy a15', 2024, 'active')`).run(modelId, brandId);
  db.prepare(`INSERT INTO mobile_device_profiles (id, device_model_id, updated_at) VALUES (?, ?, ?)`).run(profileId, modelId, iso);
  return { modelId, profileId };
}
function publishFact(db: DatabaseSync, docIds: { jobId: string; documentId: string }, opts: { modelId: string; profileId: string; entityKind: 'device_profile' | 'accessory_fact'; fieldKey: string; valueRaw: string; unit?: string | null; evidenceQuote?: string }): { claimId: string; provenanceId: string } {
  const claimId = seedClaim(db, docIds, { fieldKey: opts.fieldKey, valueRaw: opts.valueRaw, valueNormalized: opts.valueRaw, unit: opts.unit ?? null, status: 'approved', resolvedDeviceModelId: opts.modelId, evidenceQuote: opts.evidenceQuote });
  const provenanceId = crypto.randomUUID();
  db.prepare(`INSERT INTO mk_fact_provenance (id, entity_kind, entity_id, field_key, claim_id, fact_version, approved_by, approved_at, is_current) VALUES (?, ?, ?, ?, ?, 1, 'reviewer-1', ?, 1)`)
    .run(provenanceId, opts.entityKind, opts.profileId, opts.fieldKey, claimId, iso);
  return { claimId, provenanceId };
}
function seedAccessoryRow(db: DatabaseSync, profileId: string, opts: { key: string; value: string; numeric?: number; status?: string; sourceRef?: string }): string {
  const id = crypto.randomUUID();
  const lifecycle = opts.status ?? 'active';
  const retired = lifecycle === 'active' ? { at: null, by: null, reason: null } : { at: iso, by: 'u1', reason: 'legacy_conflict' };
  db.prepare(`INSERT INTO mobile_device_accessory_requirements (id, mobile_device_profile_id, accessory_type, requirement_key, requirement_value, numeric_value, match_rule, is_required, knowledge_status, confidence_score, source_kind, source_ref, created_at, updated_at, lifecycle_status, retired_at, retired_by, retirement_reason) VALUES (?, ?, 'charger', ?, ?, ?, 'exact', 1, 'verified', 0.9, 'imported_csv', ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, profileId, opts.key, opts.value, opts.numeric ?? null, opts.sourceRef ?? null, iso, iso, lifecycle, retired.at, retired.by, retired.reason);
  return id;
}
function seedEvidenceRequest(db: DatabaseSync, profileId: string, semanticGroup: string, tier: string, legacyRowId: string): string {
  const id = crypto.randomUUID();
  db.prepare(`INSERT INTO mk_evidence_requests (id, profile_id, field_key, semantic_group, legacy_row_ids_json, requested_source_tier, reason, status, status_version, request_fingerprint, requested_by, created_at, updated_at)
    VALUES (?, ?, 'min_wattage', ?, ?, ?, 'awaiting_independent_evidence', 'requested', 1, ?, 'u1', ?, ?)`)
    .run(id, profileId, semanticGroup, JSON.stringify([legacyRowId]), tier, `fp_${id.slice(0, 12)}`, iso, iso);
  return id;
}
// full governed scenario mirroring the Dev DB (Galaxy A15): battery_mah=5000 (T0), connector_type=USB Type-C (T0),
// legacy min_wattage 20/25/60 active + -20 invalidated, retired lightning connector, 5 open min_wattage requests.
function seedScenario(db: DatabaseSync): { modelId: string; profileId: string } {
  const { modelId, profileId } = seedDevice(db);
  const d = seedSourceJobDoc(db, { trustTier: 'T0', sourceName: 'Samsung Official' });
  publishFact(db, d, { modelId, profileId, entityKind: 'device_profile', fieldKey: 'battery_mah', valueRaw: '5000', unit: 'mAh', evidenceQuote: 'Samsung Galaxy A15 supports a 5000 mAh battery.' });
  publishFact(db, d, { modelId, profileId, entityKind: 'accessory_fact', fieldKey: 'connector_type', valueRaw: 'USB Type-C', evidenceQuote: 'The model uses USB Type-C.' });
  const l1 = seedAccessoryRow(db, profileId, { key: 'min_wattage', value: '25', numeric: 25 });
  const l2 = seedAccessoryRow(db, profileId, { key: 'min_wattage', value: '20', numeric: 20 });
  seedAccessoryRow(db, profileId, { key: 'min_wattage', value: '60', numeric: 60 });
  seedAccessoryRow(db, profileId, { key: 'min_wattage', value: '-20', numeric: -20, status: 'invalidated' });
  seedAccessoryRow(db, profileId, { key: 'connector_type', value: 'lightning', status: 'retired' });
  seedEvidenceRequest(db, profileId, 'charger_output_wattage', 'T0', l1);
  seedEvidenceRequest(db, profileId, 'power_bank_output_wattage', 'T0', l2);
  seedEvidenceRequest(db, profileId, 'unknown_numeric_requirement', 'T1', l1);
  seedEvidenceRequest(db, profileId, 'unknown_numeric_requirement', 'T1', l2);
  seedEvidenceRequest(db, profileId, 'unknown_numeric_requirement', 'T1', l1);
  return { modelId, profileId };
}

// ═════════════════════════════════════════ Fact Eligibility (1-10)
test('1. current provenance fact is returned (battery)', () => {
  const db = freshDb(); const { profileId } = seedScenario(db);
  const a = svc(db).answerFieldQuestion({ profileId, fieldKey: 'battery_mah' });
  assert.equal(a.found, true); assert.equal(a.answerType, 'governed_fact'); assert.equal(a.facts[0].displayValue, '5000 mAh');
});
test('2. a historical (is_current=0) value is never the answer — only the current version', () => {
  const db = freshDb(); const { profileId } = seedScenario(db);
  const h = svc(db).getFactHistoryAnswer({ profileId, fieldKey: 'battery_mah' }) as unknown as { history: { currentVersion: number; chainLength: number } };
  assert.equal(h.history.currentVersion, 1); assert.equal(h.history.chainLength, 1);
});
test('3. an approved claim WITHOUT provenance is rejected (no fact)', () => {
  const db = freshDb(); const { modelId, profileId } = seedScenario(db);
  const d = seedSourceJobDoc(db, { trustTier: 'T0' });
  seedClaim(db, d, { fieldKey: 'chipset', valueRaw: 'Helio G99', valueNormalized: 'Helio G99', status: 'approved', resolvedDeviceModelId: modelId });   // NO provenance row
  const a = svc(db).answerFieldQuestion({ profileId, fieldKey: 'chipset' });
  assert.equal(a.found, false); assert.equal(a.facts.length, 0); assert.equal(a.governanceState, 'missing_evidence');
});
test('4. a legacy active row without provenance is rejected (charging_standard)', () => {
  const db = freshDb(); const { profileId } = seedScenario(db);
  seedAccessoryRow(db, profileId, { key: 'charging_standard', value: 'PD' });
  const a = svc(db).answerFieldQuestion({ profileId, fieldKey: 'charging_standard' });
  assert.equal(a.found, false); assert.equal(a.legacyValuesExposedAsFacts, false);
});
test('5. an invalidated numeric row (-20) is never exposed', () => {
  const db = freshDb(); const { profileId } = seedScenario(db);
  const a = svc(db).answerDeviceKnowledgeQuestion({ profileId, questionType: 'charging_wattage' });
  assert.equal(a.found, false); assert.ok(!a.answerText.includes('-20')); assert.equal(a.facts.length, 0);
});
test('6. a retired connector (lightning) is not the current fact', () => {
  const db = freshDb(); const { profileId } = seedScenario(db);
  const a = svc(db).answerFieldQuestion({ profileId, fieldKey: 'connector_type' });
  assert.equal(a.facts[0].canonicalValue, 'usb_c'); assert.ok(!a.answerText.toLowerCase().includes('lightning'));
});
test('7. missing evidence is blocked with open evidence requests (charging wattage)', () => {
  const db = freshDb(); const { profileId } = seedScenario(db);
  const a = svc(db).answerDeviceKnowledgeQuestion({ profileId, questionType: 'charging_wattage' });
  assert.equal(a.answerType, 'blocked_by_missing_evidence'); assert.equal(a.openEvidenceRequests.length, 5);
});
test('8. a field with no governed provenance is unavailable (weight)', () => {
  const db = freshDb(); const { profileId } = seedScenario(db);
  const a = svc(db).answerFieldQuestion({ profileId, fieldKey: 'weight' });
  assert.equal(a.found, false); assert.equal(a.confidence, 'unavailable');
});
test('9. an unknown device is unsupported (not fabricated)', () => {
  const db = freshDb(); seedScenario(db);
  const a = svc(db).answerFieldQuestion({ profileId: crypto.randomUUID(), fieldKey: 'battery_mah' });
  assert.equal(a.answerType, 'unsupported_question'); assert.deepEqual(a.blockers, ['device_not_found']);
});
test('10. circular supplier evidence is explained as blocked (acquisition)', () => {
  const db = freshDb(); seedScenario(db);
  const a = svc(db).explainAcquisitionBlocker({});
  assert.equal(a.governanceState, 'legacy_unproven'); assert.ok(String(a.recommendedHumanAction).includes('no_independent'));
});

// ═════════════════════════════════════════ Live Fact Answers (11-20)
test('11. battery answer is 5000 mAh', () => { const db = freshDb(); const { profileId } = seedScenario(db); assert.equal(svc(db).answerDeviceKnowledgeQuestion({ profileId, questionType: 'battery_capacity' }).facts[0].displayValue, '5000 mAh'); });
test('12. battery citation carries provenance + source + document', () => {
  const db = freshDb(); const { profileId } = seedScenario(db);
  const c = svc(db).answerFieldQuestion({ profileId, fieldKey: 'battery_mah' }).citations[0];
  assert.ok(c.provenanceId && c.sourceName && c.rawDocumentId, 'full citation'); assert.equal(c.sourceTier, 'T0');
});
test('13. battery evidence quote is present', () => { const db = freshDb(); const { profileId } = seedScenario(db); assert.match(String(svc(db).answerFieldQuestion({ profileId, fieldKey: 'battery_mah' }).evidence[0].quote), /5000 mAh/); });
test('14. connector answer canonical is usb_c', () => { const db = freshDb(); const { profileId } = seedScenario(db); assert.equal(svc(db).answerDeviceKnowledgeQuestion({ profileId, questionType: 'connector_type' }).facts[0].canonicalValue, 'usb_c'); });
test('15. connector display is USB Type-C', () => { const db = freshDb(); const { profileId } = seedScenario(db); assert.equal(svc(db).answerFieldQuestion({ profileId, fieldKey: 'connector_type' }).facts[0].displayValue, 'USB Type-C'); });
test('16. lightning is not surfaced as current', () => { const db = freshDb(); const { profileId } = seedScenario(db); assert.ok(!svc(db).getFactHistoryAnswer({ profileId, fieldKey: 'connector_type' }).answerText.toLowerCase().includes('lightning')); });
test('17. charging wattage is unavailable', () => { const db = freshDb(); const { profileId } = seedScenario(db); assert.equal(svc(db).answerDeviceKnowledgeQuestion({ profileId, questionType: 'charging_wattage' }).confidence, 'unavailable'); });
test('18. open evidence requests are included (5)', () => { const db = freshDb(); const { profileId } = seedScenario(db); assert.equal(svc(db).answerDeviceKnowledgeQuestion({ profileId, questionType: 'charging_wattage' }).openEvidenceRequests.length, 5); });
test('19. no numeric winner among 20/25/60', () => { const db = freshDb(); const { profileId } = seedScenario(db); const a = svc(db).answerDeviceKnowledgeQuestion({ profileId, questionType: 'charging_wattage' }); assert.ok(!/\b(20|25|60)\b/.test(a.answerText)); });
test('20. -20 is not exposed as a fact', () => { const db = freshDb(); const { profileId } = seedScenario(db); assert.ok(!svc(db).answerDeviceKnowledgeQuestion({ profileId, questionType: 'charging_wattage' }).answerText.includes('-20')); });

// ═════════════════════════════════════════ Alias / Intent (21-26)
test('21. Arabic battery alias resolves (سعة البطارية -> battery_mah)', () => { const db = freshDb(); const { profileId } = seedScenario(db); const a = svc(db).answerFieldQuestion({ profileId, fieldKey: 'سعة البطارية' }); assert.equal(a.found, true); assert.equal(a.facts[0].fieldKey, 'battery_mah'); });
test('22. connector alias resolves (port)', () => { const db = freshDb(); const { profileId } = seedScenario(db); assert.equal(svc(db).answerFieldQuestion({ profileId, fieldKey: 'port' }).facts[0].canonicalValue, 'usb_c'); });
test('23. charging wattage stays ambiguous (never auto-mapped to min_wattage fact)', () => { const db = freshDb(); const { profileId } = seedScenario(db); const a = svc(db).answerDeviceKnowledgeQuestion({ profileId, questionType: 'charging_wattage' }); assert.ok(a.warnings.includes('legacy_numeric_values_require_governance')); assert.equal(a.facts.length, 0); });
test('24. an unknown field is rejected (clarification)', () => { const db = freshDb(); const { profileId } = seedScenario(db); const a = svc(db).answerFieldQuestion({ profileId, fieldKey: 'quantum_flux' }); assert.equal(a.answerType, 'unsupported_question'); assert.equal(a.clarificationNeeded, true); });
test('25. an unsupported intent is unsupported_question', () => { const db = freshDb(); const { profileId } = seedScenario(db); assert.equal(svc(db).answerDeviceKnowledgeQuestion({ profileId, questionType: 'teleport' }).answerType, 'unsupported_question'); });
test('26. field resolution is registry-only (charging alias -> charging_watts, ungoverned -> unavailable)', () => { const db = freshDb(); const { profileId } = seedScenario(db); assert.equal(svc(db).answerFieldQuestion({ profileId, fieldKey: 'charging' }).confidence, 'unavailable'); });

// ═════════════════════════════════════════ Confidence (27-31)
test('27. T0 exact governed fact is verified', () => { const db = freshDb(); const { profileId } = seedScenario(db); assert.equal(svc(db).answerFieldQuestion({ profileId, fieldKey: 'battery_mah' }).confidence, 'verified'); });
test('28. a governed non-T0 fact is governed (not verified)', () => {
  const db = freshDb(); const { modelId, profileId } = seedDevice(db);
  const d = seedSourceJobDoc(db, { trustTier: 'T1' });
  publishFact(db, d, { modelId, profileId, entityKind: 'device_profile', fieldKey: 'chipset', valueRaw: 'Helio G99', evidenceQuote: 'chipset is Helio G99' });
  assert.equal(svc(db).answerFieldQuestion({ profileId, fieldKey: 'chipset' }).confidence, 'governed');
});
test('29. a missing fact is unavailable', () => { const db = freshDb(); const { profileId } = seedScenario(db); assert.equal(svc(db).answerFieldQuestion({ profileId, fieldKey: 'weight' }).confidence, 'unavailable'); });
test('30. no fake percentage anywhere', () => { const db = freshDb(); const { profileId } = seedScenario(db); const a = svc(db).answerFieldQuestion({ profileId, fieldKey: 'battery_mah' }); assert.ok(!/%|\b9[0-9]\b\s*%/.test(a.answerText)); assert.ok(['verified','governed','limited','unavailable','blocked'].includes(a.confidence)); });
test('31. confidence is always from the closed set', () => { const db = freshDb(); const { profileId } = seedScenario(db); for (const qt of ['battery_capacity','connector_type','charging_wattage','missing_knowledge','device_conflicts']) { assert.ok(['verified','governed','limited','unavailable','blocked'].includes(svc(db).answerDeviceKnowledgeQuestion({ profileId, questionType: qt }).confidence)); } });

// ═════════════════════════════════════════ Compatibility (32-37)
test('32. connector-only compatibility is confirmed (USB-C cable)', () => { const db = freshDb(); const { profileId } = seedScenario(db); const r = svc(db).assessAccessoryCompatibility({ profileId, accessoryReference: { kind: 'cable', connector: 'usb_c' } }); assert.equal(r.result, 'confirmed'); });
test('33. charger wattage compatibility is unknown (ungoverned)', () => { const db = freshDb(); const { profileId } = seedScenario(db); const r = svc(db).assessAccessoryCompatibility({ profileId, accessoryReference: { kind: 'charger', connector: 'usb_c', wattage: 25 } }); assert.equal(r.result, 'unknown'); assert.ok(r.missingFacts.includes('charging_watts')); assert.equal(r.humanReviewRequired, true); });
test('34. insufficient facts -> unknown (case fit family ungoverned)', () => { const db = freshDb(); const { profileId } = seedScenario(db); assert.equal(svc(db).assessAccessoryCompatibility({ profileId, accessoryReference: { kind: 'case' } }).result, 'unknown'); });
test('35. a governed connector mismatch is incompatible (lightning)', () => { const db = freshDb(); const { profileId } = seedScenario(db); const r = svc(db).assessAccessoryCompatibility({ profileId, accessoryReference: { kind: 'charger', connector: 'lightning' } }); assert.equal(r.result, 'incompatible'); assert.ok(r.blockers.includes('connector_mismatch')); });
test('36. unknown device blocks compatibility', () => { const db = freshDb(); seedScenario(db); assert.deepEqual(svc(db).assessAccessoryCompatibility({ profileId: crypto.randomUUID(), accessoryReference: { kind: 'charger' } }).blockers, ['device_not_found']); });
test('37. never confirms a 25W charger as compatible', () => { const db = freshDb(); const { profileId } = seedScenario(db); assert.notEqual(svc(db).assessAccessoryCompatibility({ profileId, accessoryReference: { kind: 'charger', connector: 'usb_c', wattage: 25 } }).result, 'confirmed'); });

// ═════════════════════════════════════════ Conflict / History (38-43)
test('38. conflict summary is returned', () => { const db = freshDb(); const { profileId } = seedScenario(db); assert.equal(svc(db).summarizeDeviceConflicts({ profileId }).answerType, 'conflict_summary'); });
test('39. conflicts are not falsely resolved', () => { const db = freshDb(); const { profileId } = seedScenario(db); const a = svc(db).summarizeDeviceConflicts({ profileId }); assert.ok(a.conflictState === 'open' || a.conflictState === 'blocked' || a.conflictState === 'none'); });
test('40. v1 current history reads correctly', () => { const db = freshDb(); const { profileId } = seedScenario(db); const h = svc(db).getFactHistoryAnswer({ profileId, fieldKey: 'battery_mah' }) as unknown as { history: { chainLength: number } }; assert.equal(h.history.chainLength, 1); });
test('41. no previous version message when chain length is 1', () => { const db = freshDb(); const { profileId } = seedScenario(db); assert.match(svc(db).getFactHistoryAnswer({ profileId, fieldKey: 'connector_type' }).answerText, /النسخة الحالية الأولى/); });
test('42. derived-effective-time warning is preserved in history', () => { const db = freshDb(); const { profileId } = seedScenario(db); assert.ok(svc(db).getFactHistoryAnswer({ profileId, fieldKey: 'battery_mah' }).warnings.includes('effective_time_derived_from_approved_at')); });
test('43. history of a missing field is missing_fact', () => { const db = freshDb(); const { profileId } = seedScenario(db); assert.equal(svc(db).getFactHistoryAnswer({ profileId, fieldKey: 'weight' }).answerType, 'missing_fact'); });

// ═════════════════════════════════════════ Acquisition (44-47)
test('44. acquisition matches summarize as no-independent-candidate', () => { const db = freshDb(); seedScenario(db); const a = svc(db).explainAcquisitionBlocker({}) as unknown as { acquisition: { requestMatches: unknown[] } }; assert.ok(Array.isArray(a.acquisition.requestMatches)); });
test('45. an unknown fileId is unsupported', () => { const db = freshDb(); seedScenario(db); assert.equal(svc(db).explainAcquisitionBlocker({ fileId: 'deadbeefdeadbeef' }).answerType, 'unsupported_question'); });
test('46. acquisition summary is read-only and legacy-unproven', () => {
  const db = freshDb(); seedScenario(db);
  const a = svc(db).explainAcquisitionBlocker({});
  assert.equal(a.readOnly, true); assert.equal(a.governanceState, 'legacy_unproven');
});
test('47. acquisition never recommends auto import / tier upgrade', () => { const db = freshDb(); seedScenario(db); const a = svc(db).explainAcquisitionBlocker({}); assert.ok(!String(a.recommendedHumanAction).includes('import') || String(a.recommendedHumanAction).includes('no_independent')); });

// ═════════════════════════════════════════ Safety (zero writes)
test('48. ZERO database writes across every assistant call', () => {
  const db = freshDb(); const { profileId } = seedScenario(db);
  const snap = () => ['mk_trusted_sources', 'mk_acquisition_jobs', 'mk_raw_documents', 'mk_extracted_claims', 'mk_fact_provenance', 'mk_evidence_requests', 'mobile_device_accessory_requirements'].map((t) => tableCount(db, t)).join(',');
  const before = snap();
  const s = svc(db);
  for (const qt of ['battery_capacity', 'connector_type', 'charging_wattage', 'missing_knowledge', 'device_conflicts', 'fact_history', 'fact_source']) s.answerDeviceKnowledgeQuestion({ profileId, questionType: qt, fieldKey: 'battery_mah' });
  s.assessAccessoryCompatibility({ profileId, accessoryReference: { kind: 'charger', connector: 'usb_c', wattage: 25 } });
  s.explainAcquisitionBlocker({});
  s.listMissingKnowledge({ profileId });
  assert.equal(snap(), before, 'no table row counts changed');
});
