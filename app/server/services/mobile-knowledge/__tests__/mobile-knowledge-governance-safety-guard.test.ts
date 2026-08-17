import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16C safety guard (static): governed review/conflict/publishing. Publishing is the SOLE fact writer and only
// ever touches mobile_device_profiles + mobile_device_accessory_requirements + the mk_* platform tables. No
// products/inventory/price/POS/finance/messaging writes, no governed Compatibility Studio approval tables, no
// renderer-chosen table/column/writer/SQL, no Ollama/network/embeddings, no migration 125, no auto approval.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const review = read('app/server/services/mobile-knowledge/mobile-knowledge-claim-review.service.ts');
const conflict = read('app/server/services/mobile-knowledge/mobile-knowledge-claim-conflict.service.ts');
const publishing = read('app/server/services/mobile-knowledge/mobile-knowledge-fact-publishing.service.ts');
const contract = read('app/server/services/mobile-knowledge/mobile-knowledge-review-contract.ts');
const handler = read('app/electron/ipc/handlers/register-mobile-knowledge.ts');
const registry = read('app/server/services/mobile-knowledge/mobile-knowledge-field-registry.ts');
const lifecycle = read('app/server/services/mobile-knowledge/mobile-knowledge-accessory-fact-lifecycle.service.ts');
const accessoryMatching = read('app/server/services/mobile-knowledge/mobile-knowledge-accessory-matching.service.ts');
const supplierAcceptance = read('app/server/services/mobile-knowledge/mobile-knowledge-supplier-acceptance.service.ts');
const all = [review, conflict, publishing, contract, lifecycle].join('\n');

const writes = (sql: string): string[] => [...sql.matchAll(/(?:INSERT\s+(?:OR\s+\w+\s+)?INTO|UPDATE|DELETE\s+FROM)\s+([a-z_][a-z0-9_]*)/gi)].map((m) => m[1]);

test('A. publishing writes ONLY the approved fact/knowledge tables — never a business table', () => {
  const ALLOWED = new Set([
    'mobile_device_profiles', 'mobile_device_accessory_requirements',   // the two registry publishers
    'mk_fact_provenance', 'mk_extracted_claims',                        // provenance + claim status (incl. legacy resolution)
  ]);
  for (const t of writes(publishing)) assert.ok(ALLOWED.has(t), `publishing writes an unexpected table: ${t}`);
  const FORBIDDEN = /\b(products|inventory|stock|prices?|cashbox|sales|purchases|invoices?|ledger|journal|whatsapp|campaign|telegram|compatibility_profiles|device_profile_links|product_profile_links|product_graph_edges)\b/i;
  assert.doesNotMatch(publishing, new RegExp(`(INSERT|UPDATE|DELETE)[\\s\\S]{0,40}${FORBIDDEN.source}`, 'i'), 'no business/governed-compat write');
  // MKI-16C-R2: legacy reconciliation NEVER deletes (retirement is schema-blocked, never DELETE)
  assert.doesNotMatch(publishing, /DELETE\s+FROM/i, 'no DELETE anywhere in the publisher (retirement is non-destructive/blocked)');
  assert.ok(publishing.includes('inspectDestinationState') && publishing.includes('conflicting_legacy_values'), 'legacy destination guard present');
});

test('B. review writes only claim status/curation; conflict writes only claim + conflict tables', () => {
  for (const t of writes(review)) assert.ok(['mk_extracted_claims', 'mobile_device_profiles', 'device_brands', 'device_models', 'device_families'].includes(t), `review writes unexpected: ${t}`);
  for (const t of writes(conflict)) assert.ok(['mk_extracted_claims', 'mk_claim_conflicts'].includes(t), `conflict writes unexpected: ${t}`);
});

test('C. the write TARGET is code-owned: table/column come from the Field Registry, never from a renderer field', () => {
  // physical column maps are literal in the publisher; no dynamic column from input
  assert.ok(publishing.includes('DEVICE_PROFILE_COLUMN') && publishing.includes('ACCESSORY_REQUIREMENT'), 'code-owned target maps');
  assert.ok(registry.includes('publisher:') && registry.includes('device_profile_writer') && registry.includes('mki9d_accessory_importer'), 'registry owns the publisher choice');
  // the UPDATE column is only ever interpolated from the whitelisted map variable, never from input/claim text
  assert.ok(/SET \$\{column\}/.test(publishing), 'column comes from the whitelisted map variable');
  assert.doesNotMatch(publishing, /SET \$\{[^}]*(input|payload|req|field_key|fieldKey)[^}]*\}/, 'never a renderer/claim-derived column');
});

test('D. confirm + session actor are mandatory server-side; no actor is ever taken from a renderer payload', () => {
  assert.ok(review.includes("input.confirm !== true") && conflict.includes("input.confirm !== true") && publishing.includes("input.confirm !== true"), 'confirm enforced in all three');
  assert.ok(review.includes('actorId is required') && publishing.includes('actorId is required'), 'actor required');
  // IPC stamps the actor from the session for every 16C manage channel
  const block = handler.slice(handler.indexOf('MKI-16C'));
  for (const ch of ['resolveClaimDevice', 'submitClaimReviewDecision', 'resolveClaimConflict', 'publishReviewedClaim', 'publishReviewedClaimsBatch', 'detectClaimConflict']) {
    const idx = block.indexOf(`'mobileKnowledge:${ch}'`);
    assert.ok(idx >= 0, `channel present: ${ch}`);
    assert.match(block.slice(idx, idx + 700), /actorId: session\.user\.id/, `${ch} stamps the session actor`);
  }
});

test('E. no auto-decision / no bulk approve / no publish-all / no force / no conflict bypass', () => {
  assert.doesNotMatch(all, /autoApprove|approveAll|publishAll|forcePublish|bypassConflict|autoResolve|autoWinner/i, 'no forbidden auto/all/force concept');
  // closed decision contract only
  assert.ok(contract.includes("'approve_for_publishing'") && contract.includes("'reject'") && contract.includes("'edit_and_approve'") && contract.includes("'defer'"), 'closed review decisions');
  assert.ok(contract.includes('MAX_PUBLISH_BATCH = 20'), 'hard batch cap');
  // an open conflict blocks publishing (the gate is consulted in classify)
  assert.ok(publishing.includes('hasOpenConflict') && publishing.includes("'conflict_open'"), 'open conflict blocks publish');
});

test('F. IPC surface: 6 view reads + 5/6 manage writes; no approve-all/publish-all/force channel', () => {
  const esc = (s: string) => s.replace(/[:.]/g, (m) => '\\' + m);
  for (const ch of ['listClaimsForReview', 'getClaimReviewDetail', 'listOpenClaimConflicts', 'getConflictDetail', 'getPublishingPreview', 'getFactProvenanceHistory']) {
    assert.match(handler, new RegExp(`ipcMain\\.handle\\(\\s*'${esc('mobileKnowledge:' + ch)}'\\s*,\\s*withPermission\\('compatibility\\.view'`), `${ch} must be view`);
  }
  for (const ch of ['resolveClaimDevice', 'submitClaimReviewDecision', 'detectClaimConflict', 'resolveClaimConflict', 'publishReviewedClaim', 'publishReviewedClaimsBatch']) {
    assert.match(handler, new RegExp(`ipcMain\\.handle\\(\\s*'${esc('mobileKnowledge:' + ch)}'\\s*,\\s*withPermission\\('compatibility\\.manage'`), `${ch} must be manage`);
  }
  for (const forbidden of ['approveAllClaims', 'publishAllFacts', 'forcePublish', 'bypassConflict', 'setPublisherTable', 'setWriteColumn']) {
    assert.ok(!handler.includes(forbidden), `forbidden channel: ${forbidden}`);
  }
});

test('G. no Ollama / network / embeddings in the governance services; no migration 125', () => {
  // invocation tokens only (the word "Ollama" may appear in an explanatory comment describing what is FORBIDDEN)
  assert.doesNotMatch(all, /\.generateStructured|:11434|\bfetch\s*\(|new OllamaGateway|OllamaGatewayService/i, 'no Ollama/network invocation in 16C');
  assert.doesNotMatch(all, /mk_embeddings|\.embed\b|generateEmbedding/i, 'no embeddings invocation');
  const migrations = readdirSync(resolve(ROOT, 'app/server/db/migrations')).filter((f) => /^\d+_/.test(f)).sort();
  // MKI-16D adds exactly one migration (125); nothing beyond it.
  assert.equal(migrations[migrations.length - 1], '126_mobile_evidence_requests.sql', '126 (16F-R3 additive) is the highest migration (no 127+)');
  assert.ok(!all.includes('ALTER TABLE') && !all.includes('CREATE TABLE'), 'no runtime schema mutation in the services');
});

test('I. MKI-16D lifecycle: non-destructive (no DELETE), operational readers filter active, closed source policy', () => {
  // the lifecycle service NEVER deletes a row — only lifecycle_status transitions
  assert.doesNotMatch(lifecycle, /DELETE\s+FROM/i, 'lifecycle service issues no DELETE (retire/supersede/invalidate only)');
  const lifeWrites = [...lifecycle.matchAll(/(?:INSERT\s+(?:OR\s+\w+\s+)?INTO|UPDATE|DELETE\s+FROM)\s+([a-z_][a-z0-9_]*)/gi)].map((m) => m[1]);
  const ALLOWED = new Set(['mobile_device_accessory_requirements', 'mk_fact_provenance', 'mk_extracted_claims']);
  for (const t of lifeWrites) assert.ok(ALLOWED.has(t), `lifecycle writes unexpected table: ${t}`);
  // operational accessory readers are constrained to active rows
  for (const m of accessoryMatching.matchAll(/FROM mobile_device_accessory_requirements[\s\S]{0,200}?(?=`|\))/g)) {
    assert.match(m[0], /lifecycle_status\s*=\s*'active'/, 'accessory-matching reads only active rows');
  }
  assert.match(supplierAcceptance, /mobile_device_accessory_requirements[\s\S]{0,180}lifecycle_status\s*=\s*'active'/, 'supplier-acceptance dedup reads only active rows');
  // closed source-protection policy (no free text)
  assert.ok(contract.includes('SOURCE_RETIREMENT_POLICY') && contract.includes('protected_replacement_only') && contract.includes('blocked_unknown'), 'closed source policy');
  // stale-preview guard + fingerprints
  assert.ok(lifecycle.includes('destinationFingerprint') && lifecycle.includes('stale_preview'), 'stale-preview fingerprint guard');

  // MKI-16D-R1: the retirement path is a SEPARATE method that performs NO provenance/fact/adoption/finalization —
  // decoupled from publishing. Extract the retireConflictingRowsOnly method body and prove the absence.
  const start = lifecycle.indexOf('private retireConflictingRowsOnly');
  assert.ok(start >= 0, 'retireConflictingRowsOnly method exists (separated path)');
  // method body ends at the next "private " declaration
  const rest = lifecycle.slice(start + 40);
  const end = rest.indexOf('\n  private ');
  const body = rest.slice(0, end > 0 ? end : rest.length);
  for (const forbidden of ['insertProvenance', 'insertGovernedRow', 'legacy_fact_adopted', 'provenance_created', 'publish_reconciled', 'factsAdopted = 1', 'factsInserted = 1', 'provenanceInserted = 1', 'claimsFinalized = 1']) {
    assert.ok(!body.includes(forbidden), `retirement path must NOT contain: ${forbidden}`);
  }
  // and the retire path returns the decoupling flags
  assert.ok(body.includes('lifecycleOnly: true') && body.includes('publishingPerformed: false') && body.includes('provenanceCreated: false') && body.includes('claimFinalized: false'), 'retire response declares the decoupling');
  // provenance/adoption still exist ONLY in the adoption path (transactionalAdopt)
  assert.ok(lifecycle.includes('transactionalAdopt') && lifecycle.slice(lifecycle.indexOf('transactionalAdopt')).includes('insertProvenance'), 'adoption path still owns provenance');

  // MKI-16D-R2: adoption requires an EXPLICIT selected row — NO fallback to the first equivalent / rows[0] / SQL order.
  const adoptStart = lifecycle.indexOf("if (decision === 'adopt_equivalent_legacy')");
  const adoptBody = lifecycle.slice(adoptStart, lifecycle.indexOf('transactionalAdopt(ctx', adoptStart) + 200);
  assert.ok(adoptBody.includes('selected_legacy_row_required') && adoptBody.includes('normalizeRowIds(input.selectedRowIds)'), 'adoption reads an explicit selected row id');
  assert.ok(!/activeRows\.find\(\(r\)\s*=>\s*r\.equivalent\)/.test(adoptBody), 'NO fallback: never picks the first equivalent row');
  assert.ok(!/equivalentRows\[0\]|rows\.at\(0\)|activeRows\[0\]/.test(adoptBody), 'NO rows[0]/at(0) auto-selection');
  // the adoption transaction asserts selected === adopted and touches NO destination row / lifecycle
  const adoptTx = lifecycle.slice(lifecycle.indexOf('private transactionalAdopt'));
  const adoptTxBody = adoptTx.slice(0, adoptTx.indexOf('\n  private ', 1) > 0 ? adoptTx.indexOf('\n  private ', 1) : adoptTx.length);
  assert.ok(adoptTxBody.includes('adoptedLegacyRowId: selectedLegacyRowId'), 'adopted === selected');
  for (const forbidden of ['transitionRow', 'INSERT INTO mobile_device_accessory_requirements', 'UPDATE mobile_device_accessory_requirements', 'insertGovernedRow']) {
    assert.ok(!adoptTxBody.includes(forbidden), `adoption transaction must NOT: ${forbidden}`);
  }
});

test('J. MKI-16D IPC: lifecycle preview/history are view; resolution is manage with session actor; no delete/force', () => {
  const esc = (s: string) => s.replace(/[:.]/g, (m) => '\\' + m);
  for (const ch of ['getLegacyResolutionPreview', 'getAccessoryFactLifecycleHistory']) {
    assert.match(handler, new RegExp(`ipcMain\\.handle\\(\\s*'${esc('mobileKnowledge:' + ch)}'\\s*,\\s*withPermission\\('compatibility\\.view'`), `${ch} view`);
  }
  const idx = handler.indexOf(`'mobileKnowledge:resolveLegacyDestinationConflict'`);
  assert.ok(idx >= 0 && /withPermission\('compatibility\.manage'/.test(handler.slice(idx, idx + 120)), 'resolution is manage');
  assert.match(handler.slice(idx, idx + 1400), /actorId: session\.user\.id/, 'resolution stamps the session actor');
  for (const bad of ['deleteRow', 'forceRetire', 'retireAll', 'hardDelete', 'bypassPolicy']) assert.ok(!handler.includes(bad), `forbidden concept: ${bad}`);
});

test('H. one atomic transaction per publish with rollback; provenance uniqueness relied upon', () => {
  assert.ok(publishing.includes("this.db.exec('BEGIN')") && publishing.includes("this.db.exec('ROLLBACK')") && publishing.includes("this.db.exec('COMMIT')"), 'transactional publish');
  assert.ok(publishing.includes('version_and_supersede') || publishing.includes('superseded_by_provenance_id'), 'version-and-supersede on replacement');
  assert.ok(publishing.includes('reconcile') && publishing.includes('holds'), 'reconciliation present');
});
