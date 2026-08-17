import { ipcMain } from '../../electron-shim.js';
import { IpcRegisterContext } from '../context.js';
import { IpcBoundaryHelpers } from '../shared.js';
import { MobileKnowledgeImportService } from '../../../server/services/mobile-knowledge/mobile-knowledge-import.service.js';
import { MobileKnowledgeSearchService } from '../../../server/services/mobile-knowledge/mobile-knowledge-search.service.js';
import { MobileKnowledgeProductLinkService } from '../../../server/services/mobile-knowledge/mobile-knowledge-product-link.service.js';
import { MobileKnowledgeCompatibilityBridgeService } from '../../../server/services/mobile-knowledge/mobile-knowledge-compatibility-bridge.service.js';
import { MobileKnowledgeAccessoryMatchingService } from '../../../server/services/mobile-knowledge/mobile-knowledge-accessory-matching.service.js';
import { MobileKnowledgeSourceAcquisitionService } from '../../../server/services/mobile-knowledge/mobile-knowledge-source-acquisition.service.js';
import { MobileKnowledgeSupplierOnboardingService } from '../../../server/services/mobile-knowledge/mobile-knowledge-supplier-onboarding.service.js';
import { MobileKnowledgeSupplierQualityDashboardService } from '../../../server/services/mobile-knowledge/mobile-knowledge-supplier-quality-dashboard.service.js';
import { MobileKnowledgeSupplierAcceptanceService } from '../../../server/services/mobile-knowledge/mobile-knowledge-supplier-acceptance.service.js';
import { MobileKnowledgeMappingSuggestionService } from '../../../server/services/mobile-knowledge/mobile-knowledge-mapping-suggestion.service.js';
import { MobileKnowledgeTrustedSourceService } from '../../../server/services/mobile-knowledge/mobile-knowledge-trusted-source.service.js';
import { MobileKnowledgeAcquisitionJobService } from '../../../server/services/mobile-knowledge/mobile-knowledge-acquisition-job.service.js';
import { MobileKnowledgeClaimExtractionService } from '../../../server/services/mobile-knowledge/mobile-knowledge-claim-extraction.service.js';
import { MobileKnowledgeClaimReviewService } from '../../../server/services/mobile-knowledge/mobile-knowledge-claim-review.service.js';
import { MobileKnowledgeClaimConflictService } from '../../../server/services/mobile-knowledge/mobile-knowledge-claim-conflict.service.js';
import { MobileKnowledgeFactPublishingService } from '../../../server/services/mobile-knowledge/mobile-knowledge-fact-publishing.service.js';
import { MobileKnowledgeAccessoryFactLifecycleService } from '../../../server/services/mobile-knowledge/mobile-knowledge-accessory-fact-lifecycle.service.js';
import { MobileKnowledgeProvenanceExplorerService } from '../../../server/services/mobile-knowledge/mobile-knowledge-provenance-explorer.service.js';
import { MobileKnowledgeNumericLegacyGovernanceService } from '../../../server/services/mobile-knowledge/mobile-knowledge-numeric-legacy-governance.service.js';
import { MobileKnowledgeNumericLegacyResolutionService } from '../../../server/services/mobile-knowledge/mobile-knowledge-numeric-legacy-resolution.service.js';
import { MobileKnowledgeNumericSemanticClassificationService } from '../../../server/services/mobile-knowledge/mobile-knowledge-numeric-semantic-classification.service.js';
import { MobileKnowledgeEvidenceRequestService } from '../../../server/services/mobile-knowledge/mobile-knowledge-evidence-request.service.js';
import { MobileKnowledgeProtectedSourceReplacementService } from '../../../server/services/mobile-knowledge/mobile-knowledge-protected-source-replacement.service.js';
import { MobileKnowledgeProvenanceVersioningService } from '../../../server/services/mobile-knowledge/mobile-knowledge-provenance-versioning.service.js';
import { MobileKnowledgeConflictCenterService } from '../../../server/services/mobile-knowledge/mobile-knowledge-conflict-center.service.js';
import { MobileKnowledgeFieldCatalogService } from '../../../server/services/mobile-knowledge/mobile-knowledge-field-catalog.service.js';
import { MobileKnowledgeAcquisitionReadinessService } from '../../../server/services/mobile-knowledge/mobile-knowledge-acquisition-readiness.service.js';
import { MobileKnowledgeAssistantService } from '../../../server/services/mobile-knowledge/mobile-knowledge-assistant.service.js';
import { MobileKnowledgeSemanticReadinessService } from '../../../server/services/mobile-knowledge/mobile-knowledge-semantic-readiness.service.js';
import { MobileKnowledgeSemanticRetrievalService } from '../../../server/services/mobile-knowledge/mobile-knowledge-semantic-retrieval.service.js';
import { MobileKnowledgeCorpusGovernanceService } from '../../../server/services/mobile-knowledge/mobile-knowledge-corpus-governance.service.js';
import { MobileKnowledgeEvidenceIntakeReadinessService } from '../../../server/services/mobile-knowledge/mobile-knowledge-evidence-intake-readiness.service.js';
import { localEmbedQuery, localRuntimeCheck } from '../mobile-knowledge-embedding-runtime.js';
import { OllamaGatewayService } from '../../../server/services/ai/ollama-gateway.service.js';
import { AiSafetyService } from '../../../server/services/ai/ai-safety.service.js';
import { AiContextBuilderService } from '../../../server/services/ai/ai-context-builder.service.js';

// Phase MKI-4C: IPC bridge for the Mobile Knowledge importer. Bridge-only (no UI). The import channels are
// permission-gated (compatibility.manage — the same device-registry management permission this feature reuses),
// delegate to MobileKnowledgeImportService, run NO SQL directly, and never touch products/stock/price. analyze
// is read-only preview; approve requires an explicit approve:true from the caller AND stamps the actor from the
// authenticated session (never trusting a renderer-supplied actor); reject only clears a preview session.
// Phase MKI-5B: read-only search channels gated by compatibility.view (view-only access), delegating to the
// SELECT-only MobileKnowledgeSearchService. No writes, no products/stock/price, no network, no UI yet.
// Single service instances are held so importer preview sessions persist across analyze -> approve calls.
const mobileKnowledgeImportService = new MobileKnowledgeImportService();
const mobileKnowledgeSearchService = new MobileKnowledgeSearchService();
const mobileKnowledgeProductLinkService = new MobileKnowledgeProductLinkService();
// Phase MKI-8F4: read-only compatibility bridge (SELECT-only; reuses the governed Compatibility Studio schema).
const mobileKnowledgeCompatibilityBridgeService = new MobileKnowledgeCompatibilityBridgeService();
// Phase MKI-9F: read-only accessory MATCHING bridge (SELECT-only; Compatibility Studio remains the only source of
// governed compatibility). Exposes only the three read methods of the MKI-9E service — no approve/import/write.
const mobileKnowledgeAccessoryMatchingService = new MobileKnowledgeAccessoryMatchingService();
// Phase MKI-10B_FULL: Source Acquisition analyzer. analyze/get/reject are read-only (compatibility.view) and write
// nothing; approve is gated by compatibility.manage, stamps the actor from the session, and routes persistence ONLY
// through the approve-gated MKI-9D importer. No products/stock/price/POS, no governed compatibility, no messaging.
const mobileKnowledgeSourceAcquisitionService = new MobileKnowledgeSourceAcquisitionService();
// Phase MKI-11A: Supplier Onboarding & Field Mapping Wizard. supplier/template CRUD + template-driven analyze
// (read-only) + approve (routes through MKI-10B -> MKI-9D). Writes only the three MKI-11A onboarding tables; never
// products/stock/price/POS, never governed compatibility, never messaging. actor stamped from the session.
const mobileKnowledgeSupplierOnboardingService = new MobileKnowledgeSupplierOnboardingService();
// Phase MKI-13A: Supplier Data Quality Dashboard. Read-only, advisory. All channels are compatibility.view and the
// service performs SELECT-only reads + read-only analyze; it never approves, never writes facts/products/POS.
const mobileKnowledgeSupplierQualityDashboardService = new MobileKnowledgeSupplierQualityDashboardService();
// Phase MKI-14A: Supplier real-data acceptance. preview/reconcile/reject are read-only (compatibility.view);
// approve (compatibility.manage) stamps the actor from the session, re-verifies provenance server-side, enforces
// file-level idempotency, and routes facts ONLY through the approve-gated MKI-9D path. Writes only acceptance
// lifecycle rows in the existing template-audit table. No products/stock/price/POS/governed/messaging.
const mobileKnowledgeSupplierAcceptanceService = new MobileKnowledgeSupplierAcceptanceService();
// Phase MKI-15 (Workstream B): header mapping suggestions. PURE read-only advisory service — no DB handle, no
// network, nothing persisted. Suggestions never create/update a template; that stays an explicit MKI-11A action.
const mobileKnowledgeMappingSuggestionService = new MobileKnowledgeMappingSuggestionService();
// Phase MKI-16A: Trusted Knowledge Foundation. Registry lifecycle is create/update/activate/deactivate ONLY (no
// delete API; a migration-124 trigger also aborts SQL DELETE). Jobs/documents: manual_paste/local_file capture,
// immutable evidence, purge = evaluate + markPurgeable only. All events go to mk_knowledge_audit_events
// (append-only). No Ollama, no claims extraction, no fact publishing, no network in this phase.
const mobileKnowledgeTrustedSourceService = new MobileKnowledgeTrustedSourceService();
const mobileKnowledgeAcquisitionJobService = new MobileKnowledgeAcquisitionJobService();
// Phase MKI-16B: structured claim extraction through the EXISTING Ollama gateway only (localhost-validated,
// JSON-only, Zod-verified, one parse/schema retry, redacted request log). Ollama is extractor/analyst ONLY —
// output is contract-constrained data; NO approve/publish/conflict channel exists in this phase.
const mki16bGateway = new OllamaGatewayService(new AiSafetyService(), new AiContextBuilderService());
const mobileKnowledgeClaimExtractionService = new MobileKnowledgeClaimExtractionService({
  gateway: mki16bGateway, jobs: mobileKnowledgeAcquisitionJobService,
});
// Phase MKI-16C: human claim review, conflict resolution, governed fact publishing. Review/conflict/publishing
// services own their own writes; publishing is the SOLE fact writer. Renderer never sends actor/table/column/
// writer/SQL — the actor is stamped from the session, confirm/approve are enforced server-side, and the write
// target comes only from the code-owned Field Registry. No products/stock/price/POS/finance/messaging/network.
const mobileKnowledgeClaimConflictService = new MobileKnowledgeClaimConflictService();
const mobileKnowledgeClaimReviewService = new MobileKnowledgeClaimReviewService();
const mobileKnowledgeFactPublishingService = new MobileKnowledgeFactPublishingService({ conflicts: mobileKnowledgeClaimConflictService });
// Phase MKI-16D: non-destructive accessory-fact lifecycle + legacy conflict resolution (retire/supersede/
// invalidate/adopt/keep/defer). Never deletes a row; retirement obeys a closed source-protection policy; every
// resolution is one transaction with a stale-preview fingerprint guard, provenance, audit and reconciliation.
const mobileKnowledgeAccessoryFactLifecycleService = new MobileKnowledgeAccessoryFactLifecycleService();
// Phase MKI-16E: Device Knowledge 360, Provenance Explorer & Governed Read Models. READ-ONLY consumption. Every
// channel is compatibility.view and delegates to a SELECT-only service — no mutation, no approve/publish/retire, no
// auto-fix, no extraction, no Ollama, no network. The assistant contract reads governed current facts ONLY
// (is_current=1 + approved claim) and NEVER falls back to an unpublished claim, the physical column, or a legacy row.
const mobileKnowledgeProvenanceExplorerService = new MobileKnowledgeProvenanceExplorerService();
// Phase MKI-16F: legacy numeric fact governance PREVIEW (min_wattage first). READ-ONLY assessment / validation /
// semantic grouping / simulation. Every channel is compatibility.view and delegates to a SELECT-only service — no
// mutation, no lifecycle write, no provenance/claim/audit write, no auto-correct, no publish, no Ollama, no network.
const mobileKnowledgeNumericLegacyGovernanceService = new MobileKnowledgeNumericLegacyGovernanceService();
// Phase MKI-16F-R1: controlled invalid-negative numeric lifecycle resolution. preview is READ-ONLY (view);
// invalidate is the SOLE write (manage) — single explicit row, confirm + session actor + five fresh fingerprints,
// non-destructive (active -> invalidated, version 1 -> 2), raw value preserved, no provenance/claim/publish.
const mobileKnowledgeNumericLegacyResolutionService = new MobileKnowledgeNumericLegacyResolutionService();
// Phase MKI-16F-R2: semantic classification of legacy numeric facts. READ-ONLY derived read model — accessory_type
// is authoritative, notes/source_ref are advisory hints only, no numeric winner, no group merge, no DB write.
const mobileKnowledgeNumericSemanticClassificationService = new MobileKnowledgeNumericSemanticClassificationService();
// Phase MKI-16F-R3: governed evidence request workflow (migration 126 mk_evidence_requests). preview/list/get are
// read-only (view); create/transition are the writes (manage) with the actor stamped from the session, a closed
// legal-transition contract, optimistic status_version concurrency, and idempotency. Creates NO fact/provenance/
// claim, changes NO accessory lifecycle, no network. Preview writes nothing (no audit).
const mobileKnowledgeEvidenceRequestService = new MobileKnowledgeEvidenceRequestService();
// Phase MKI-16G: protected source replacement PREVIEW. READ-ONLY deterministic evaluator — compares a governed
// protected fact against a proposed claim and returns a closed decision (replace/keep/defer/reject) WITHOUT ever
// executing a replacement, creating provenance v2, publishing, or writing anything. Preview only.
const mobileKnowledgeProtectedSourceReplacementService = new MobileKnowledgeProtectedSourceReplacementService();
// Phase MKI-16H: provenance versioning, supersession chains & historical integrity. READ-ONLY read models +
// integrity engine + a NON-WRITING supersession simulator. Never flips is_current, never assigns fact_version/
// superseded_by, never publishes. All channels are compatibility.view; effective_from/to are derived from approved_at.
const mobileKnowledgeProvenanceVersioningService = new MobileKnowledgeProvenanceVersioningService();
// Phase MKI-16I: unified knowledge conflict resolution CENTER. READ-ONLY aggregator over the existing read
// services/tables. Owns no writer, executes no resolution, routes previews to the original services. All channels
// are compatibility.view; every conflict carries executionEligible=false.
const mobileKnowledgeConflictCenterService = new MobileKnowledgeConflictCenterService();
// Phase MKI-16J: governed device knowledge FIELD CATALOG. A PURE read-only registry/readiness contract — no DB
// handle, no writes, no live facts, no schema change. Documents the field taxonomy + destination readiness only.
const mobileKnowledgeFieldCatalogService = new MobileKnowledgeFieldCatalogService();
// Phase MKI-16K: governed local acquisition readiness & controlled import PREVIEW. READ-ONLY — discovers ALLOWLISTED
// local files, computes SHA/dedup, source/circular/parser assessment, previews candidate claims IN MEMORY, matches
// evidence requests. Performs NO live import: no source/job/document/claim creation, no Ollama, no network. The file
// path is resolved from a server-side allowlist by fileId; the renderer never supplies a path.
const mobileKnowledgeAcquisitionReadinessService = new MobileKnowledgeAcquisitionReadinessService();
const mobileKnowledgeAssistantService = new MobileKnowledgeAssistantService();
const mobileKnowledgeSemanticReadinessService = new MobileKnowledgeSemanticReadinessService();
const mobileKnowledgeSemanticRetrievalService = new MobileKnowledgeSemanticRetrievalService({ embedFn: localEmbedQuery, runtimeCheck: localRuntimeCheck });
const mobileKnowledgeCorpusGovernanceService = new MobileKnowledgeCorpusGovernanceService();
const mobileKnowledgeEvidenceIntakeReadinessService = new MobileKnowledgeEvidenceIntakeReadinessService();

export function registerMobileKnowledgeHandlers(_context: IpcRegisterContext, helpers: IpcBoundaryHelpers) {
  const { withPermission } = helpers;

  ipcMain.handle('mobileKnowledge:analyzeImportSession', withPermission('compatibility.manage', (_session, input) =>
    mobileKnowledgeImportService.analyzeImportSession((input ?? {}) as Parameters<MobileKnowledgeImportService['analyzeImportSession']>[0])));

  ipcMain.handle('mobileKnowledge:approveImportSession', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeImportService.approveImportSession({
      ...((input ?? {}) as Omit<Parameters<MobileKnowledgeImportService['approveImportSession']>[0], 'actorUserId'>),
      actorUserId: session.user.id, // server-authoritative actor; renderer cannot spoof it
    })));

  ipcMain.handle('mobileKnowledge:rejectImportSession', withPermission('compatibility.manage', (_session, input) =>
    mobileKnowledgeImportService.rejectImportSession((input ?? {}) as Parameters<MobileKnowledgeImportService['rejectImportSession']>[0])));

  // --- MKI-5B: read-only search/query (compatibility.view) ---
  ipcMain.handle('mobileKnowledge:searchDevices', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeSearchService.searchDevices((input ?? {}) as Parameters<MobileKnowledgeSearchService['searchDevices']>[0])));

  ipcMain.handle('mobileKnowledge:getDeviceProfile', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeSearchService.getDeviceProfile((input ?? {}) as Parameters<MobileKnowledgeSearchService['getDeviceProfile']>[0])));

  ipcMain.handle('mobileKnowledge:suggestSimilarDevices', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeSearchService.suggestSimilarDevices((input ?? {}) as Parameters<MobileKnowledgeSearchService['suggestSimilarDevices']>[0])));

  // --- MKI-6C: product ↔ profile linking. Read (preview/list) gated by products.view; mutating (create/remove)
  // gated by products.edit and requires an explicit confirm:true (enforced in the service). Writes only
  // product_mobile_profile_links; never products/stock/price. No direct SQL here; delegates to the link service.
  ipcMain.handle('mobileKnowledge:previewProductProfileLink', withPermission('products.view', (_session, input) =>
    mobileKnowledgeProductLinkService.previewProductProfileLink((input ?? {}) as Parameters<MobileKnowledgeProductLinkService['previewProductProfileLink']>[0])));

  ipcMain.handle('mobileKnowledge:createProductProfileLink', withPermission('products.edit', (_session, input) =>
    mobileKnowledgeProductLinkService.createProductProfileLink((input ?? {}) as Parameters<MobileKnowledgeProductLinkService['createProductProfileLink']>[0])));

  ipcMain.handle('mobileKnowledge:removeProductProfileLink', withPermission('products.edit', (_session, input) =>
    mobileKnowledgeProductLinkService.removeProductProfileLink((input ?? {}) as Parameters<MobileKnowledgeProductLinkService['removeProductProfileLink']>[0])));

  ipcMain.handle('mobileKnowledge:listProductProfileLinks', withPermission('products.view', (_session, input) =>
    mobileKnowledgeProductLinkService.listProductProfileLinks((input ?? {}) as Parameters<MobileKnowledgeProductLinkService['listProductProfileLinks']>[0])));

  ipcMain.handle('mobileKnowledge:listProfileLinkedProducts', withPermission('products.view', (_session, input) =>
    mobileKnowledgeProductLinkService.listProfileLinkedProducts((input ?? {}) as Parameters<MobileKnowledgeProductLinkService['listProfileLinkedProducts']>[0])));

  // --- MKI-14A: Supplier real-data acceptance. preview/reconcile/reject read-only (compatibility.view); approve
  // (compatibility.manage) stamps actor from session and routes facts through the approve-gated MKI-9D path only.
  ipcMain.handle('mobileKnowledge:previewSupplierAcceptance', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeSupplierAcceptanceService.previewAcceptance((input ?? {}) as Parameters<MobileKnowledgeSupplierAcceptanceService['previewAcceptance']>[0])));
  ipcMain.handle('mobileKnowledge:reconcileSupplierAcceptance', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeSupplierAcceptanceService.reconcileAcceptance((input ?? {}) as Parameters<MobileKnowledgeSupplierAcceptanceService['reconcileAcceptance']>[0])));
  ipcMain.handle('mobileKnowledge:rejectSupplierAcceptance', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeSupplierAcceptanceService.rejectAcceptance((input ?? {}) as Parameters<MobileKnowledgeSupplierAcceptanceService['rejectAcceptance']>[0])));
  // MKI-15R: read-only audit history for the سجل العمليات page (SELECT-only over the existing audit table).
  ipcMain.handle('mobileKnowledge:listSupplierAcceptanceAudit', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeSupplierAcceptanceService.listAcceptanceAuditEvents((input ?? {}) as Parameters<MobileKnowledgeSupplierAcceptanceService['listAcceptanceAuditEvents']>[0])));
  ipcMain.handle('mobileKnowledge:approveSupplierAcceptance', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeSupplierAcceptanceService.approveAcceptance({
      ...((input ?? {}) as Omit<Parameters<MobileKnowledgeSupplierAcceptanceService['approveAcceptance']>[0], 'actorId'>),
      actorId: session.user.id, // server-authoritative actor; renderer cannot spoof it
    })));

  // --- MKI-15 (Workstream B): read-only header mapping suggestions (compatibility.view). Advisory only — the
  // service is pure (no DB/network/writes) and suggestions are never persisted by this channel.
  ipcMain.handle('mobileKnowledge:suggestHeaderMappings', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeMappingSuggestionService.suggestHeaderMappings((input ?? {}) as Parameters<MobileKnowledgeMappingSuggestionService['suggestHeaderMappings']>[0])));

  // --- MKI-16A: Trusted Knowledge Foundation. Reads are compatibility.view; writes are compatibility.manage with
  // the actor stamped from the session. NO delete channel exists for sources or documents by design.
  ipcMain.handle('mobileKnowledge:listTrustedSources', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeTrustedSourceService.listTrustedSources((input ?? {}) as Parameters<MobileKnowledgeTrustedSourceService['listTrustedSources']>[0])));
  ipcMain.handle('mobileKnowledge:getTrustedSource', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeTrustedSourceService.getTrustedSource(String((input as { id?: string })?.id ?? ''))));
  ipcMain.handle('mobileKnowledge:createTrustedSource', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeTrustedSourceService.createTrustedSource({ ...((input ?? {}) as Parameters<MobileKnowledgeTrustedSourceService['createTrustedSource']>[0]), actorId: session.user.id })));
  ipcMain.handle('mobileKnowledge:updateTrustedSource', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeTrustedSourceService.updateTrustedSourceMetadata({ ...((input ?? {}) as Parameters<MobileKnowledgeTrustedSourceService['updateTrustedSourceMetadata']>[0]), actorId: session.user.id })));
  ipcMain.handle('mobileKnowledge:setTrustedSourceActive', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeTrustedSourceService.setTrustedSourceActive({ ...((input ?? {}) as Parameters<MobileKnowledgeTrustedSourceService['setTrustedSourceActive']>[0]), actorId: session.user.id })));
  ipcMain.handle('mobileKnowledge:listAcquisitionJobs', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeAcquisitionJobService.listAcquisitionJobs((input ?? {}) as Parameters<MobileKnowledgeAcquisitionJobService['listAcquisitionJobs']>[0])));
  ipcMain.handle('mobileKnowledge:getAcquisitionJob', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeAcquisitionJobService.getAcquisitionJob(String((input as { id?: string })?.id ?? ''))));
  ipcMain.handle('mobileKnowledge:createAcquisitionJob', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeAcquisitionJobService.createAcquisitionJob({ ...((input ?? {}) as Parameters<MobileKnowledgeAcquisitionJobService['createAcquisitionJob']>[0]), actorId: session.user.id })));
  ipcMain.handle('mobileKnowledge:captureAcquisitionDocument', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeAcquisitionJobService.captureDocument({ ...((input ?? {}) as Parameters<MobileKnowledgeAcquisitionJobService['captureDocument']>[0]), actorId: session.user.id })));
  ipcMain.handle('mobileKnowledge:closeAcquisitionJob', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeAcquisitionJobService.closeAcquisitionJob({ ...((input ?? {}) as Parameters<MobileKnowledgeAcquisitionJobService['closeAcquisitionJob']>[0]), actorId: session.user.id })));
  ipcMain.handle('mobileKnowledge:getRawDocument', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeAcquisitionJobService.getRawDocument(String((input as { id?: string })?.id ?? ''), { includeContent: Boolean((input as { includeContent?: boolean })?.includeContent) })));
  ipcMain.handle('mobileKnowledge:evaluateDocumentPurge', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeAcquisitionJobService.evaluatePurgeEligibility((input ?? {}) as Parameters<MobileKnowledgeAcquisitionJobService['evaluatePurgeEligibility']>[0])));
  ipcMain.handle('mobileKnowledge:markDocumentPurgeable', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeAcquisitionJobService.markPurgeable({ ...((input ?? {}) as Parameters<MobileKnowledgeAcquisitionJobService['markPurgeable']>[0]), actorId: session.user.id })));
  ipcMain.handle('mobileKnowledge:listKnowledgeAuditEvents', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeAcquisitionJobService.listKnowledgeAuditEvents((input ?? {}) as Parameters<MobileKnowledgeAcquisitionJobService['listKnowledgeAuditEvents']>[0])));

  // --- MKI-16B: structured Ollama extraction. Reads compatibility.view; start/cancel compatibility.manage with
  // the actor stamped from the session. The renderer NEVER sends prompts/actor/baseUrl/table/column; model names
  // are validated server-side against the local list. No approve/publish/conflict channel exists by design.
  ipcMain.handle('mobileKnowledge:getOllamaExtractionHealth', withPermission('compatibility.view', async () => {
    const h = await mki16bGateway.checkHealth();
    // redact: expose only what the operator needs (no raw details dump)
    const models = Array.isArray(h.details.models) ? (h.details.models as string[]) : [];
    return { ok: true, status: h.status, enabled: h.enabled, baseUrlHost: (() => { try { return new URL(h.baseUrl).host; } catch { return 'invalid'; } })(), defaultModel: h.model, models, lastCheckedAt: h.lastCheckedAt, latencyMs: h.latencyMs, lastError: String(h.details.error ?? h.details.reason ?? '') || null };
  }));
  ipcMain.handle('mobileKnowledge:listOllamaExtractionModels', withPermission('compatibility.view', async () => {
    const r = await mki16bGateway.listModels();
    return { ok: true, status: r.status, enabled: r.enabled, defaultModel: r.model, models: r.models, errorMessage: r.errorMessage };
  }));
  ipcMain.handle('mobileKnowledge:listDocumentClaims', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeClaimExtractionService.listDocumentClaims((input ?? {}) as Parameters<MobileKnowledgeClaimExtractionService['listDocumentClaims']>[0])));
  ipcMain.handle('mobileKnowledge:getExtractionSummary', withPermission('compatibility.view', () =>
    mobileKnowledgeClaimExtractionService.getExtractionSummary()));
  ipcMain.handle('mobileKnowledge:startDocumentExtraction', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeClaimExtractionService.startExtraction({
      documentId: String((input as { documentId?: string })?.documentId ?? ''),
      model: (input as { model?: string })?.model,
      actorId: session.user.id, // server-authoritative actor; renderer cannot spoof it
    })));
  ipcMain.handle('mobileKnowledge:cancelDocumentExtraction', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeClaimExtractionService.cancelExtraction({
      documentId: String((input as { documentId?: string })?.documentId ?? ''),
      actorId: session.user.id,
    })));

  // --- MKI-16C: human review + conflict resolution + governed publishing. Reads compatibility.view; every mutation
  // is compatibility.manage with the actor stamped from the session. The renderer NEVER sends actor/table/column/
  // writer/SQL; confirm/approve are re-checked server-side; the write target is chosen only by the Field Registry.
  // No approve-all, no publish-all, no force-publish, no conflict bypass — the batch is hard-capped in the service.
  ipcMain.handle('mobileKnowledge:listClaimsForReview', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeClaimReviewService.listClaimsForReview((input ?? {}) as Parameters<MobileKnowledgeClaimReviewService['listClaimsForReview']>[0])));
  ipcMain.handle('mobileKnowledge:getClaimReviewDetail', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeClaimReviewService.getClaimReviewDetail((input ?? {}) as Parameters<MobileKnowledgeClaimReviewService['getClaimReviewDetail']>[0])));
  ipcMain.handle('mobileKnowledge:listOpenClaimConflicts', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeClaimConflictService.listOpenConflicts((input ?? {}) as Parameters<MobileKnowledgeClaimConflictService['listOpenConflicts']>[0])));
  ipcMain.handle('mobileKnowledge:getConflictDetail', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeClaimConflictService.getConflictDetail((input ?? {}) as Parameters<MobileKnowledgeClaimConflictService['getConflictDetail']>[0])));
  ipcMain.handle('mobileKnowledge:getPublishingPreview', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeFactPublishingService.previewPublishing((input ?? {}) as Parameters<MobileKnowledgeFactPublishingService['previewPublishing']>[0])));
  ipcMain.handle('mobileKnowledge:getFactProvenanceHistory', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeFactPublishingService.getFactProvenanceHistory((input ?? {}) as Parameters<MobileKnowledgeFactPublishingService['getFactProvenanceHistory']>[0])));
  // MKI-16C-R2: read-only legacy-destination conflict preview (inspects the physical destination; writes nothing)
  ipcMain.handle('mobileKnowledge:getLegacyDestinationConflictPreview', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeFactPublishingService.getLegacyDestinationConflictPreview((input ?? {}) as Parameters<MobileKnowledgeFactPublishingService['getLegacyDestinationConflictPreview']>[0])));
  // MKI-16D: read-only legacy resolution preview WITH stale-guard fingerprints + accessory-fact lifecycle history
  ipcMain.handle('mobileKnowledge:getLegacyResolutionPreview', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeAccessoryFactLifecycleService.getLegacyResolutionPreview((input ?? {}) as Parameters<MobileKnowledgeAccessoryFactLifecycleService['getLegacyResolutionPreview']>[0])));
  ipcMain.handle('mobileKnowledge:getAccessoryFactLifecycleHistory', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeAccessoryFactLifecycleService.getAccessoryFactLifecycleHistory((input ?? {}) as Parameters<MobileKnowledgeAccessoryFactLifecycleService['getAccessoryFactLifecycleHistory']>[0])));
  // MKI-16D: governed non-destructive legacy resolution (adopt / retire-conflicts / keep / invalidate / defer).
  // actor from session; closed decision + reason; explicit row ids; a fresh destination fingerprint; NEVER a
  // table/column/writer/SQL/delete flag from the renderer.
  ipcMain.handle('mobileKnowledge:resolveLegacyDestinationConflict', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeAccessoryFactLifecycleService.resolveLegacyDestinationConflict({
      claimId: String((input as { claimId?: string })?.claimId ?? ''),
      decision: (input as { decision?: string })?.decision,
      selectedRowIds: Array.isArray((input as { selectedRowIds?: string[] })?.selectedRowIds) ? (input as { selectedRowIds: string[] }).selectedRowIds : undefined,
      conflictingRowIds: Array.isArray((input as { conflictingRowIds?: string[] })?.conflictingRowIds) ? (input as { conflictingRowIds: string[] }).conflictingRowIds : undefined,
      destinationFingerprint: (input as { destinationFingerprint?: string })?.destinationFingerprint,
      reasonCode: (input as { reasonCode?: string })?.reasonCode,
      note: (input as { note?: string })?.note,
      confirm: (input as { confirm?: boolean })?.confirm === true,
      actorId: session.user.id, // server-authoritative actor; renderer cannot spoof it
    })));
  // MKI-16C-R1: read-only device-model candidate search for a claim (suggestions + existing models; links nothing)
  ipcMain.handle('mobileKnowledge:searchDeviceModelsForClaim', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeClaimReviewService.searchDeviceModelsForClaim((input ?? {}) as Parameters<MobileKnowledgeClaimReviewService['searchDeviceModelsForClaim']>[0])));

  // MKI-16C-R1: operator-confirmed device resolution (closed mode contract; actor from session; the renderer sends
  // only claimId/mode/deviceModelId or brand+model/allowCreate — never actor/profileId/table/SQL).
  ipcMain.handle('mobileKnowledge:resolveClaimDevice', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeClaimReviewService.resolveClaimDevice({
      claimId: String((input as { claimId?: string })?.claimId ?? ''),
      mode: (input as { mode?: string })?.mode,
      deviceModelId: (input as { deviceModelId?: string })?.deviceModelId,
      brandName: (input as { brandName?: string })?.brandName,
      modelName: (input as { modelName?: string })?.modelName,
      allowCreate: (input as { allowCreate?: boolean })?.allowCreate === true,
      confirm: (input as { confirm?: boolean })?.confirm === true,
      actorId: session.user.id, // server-authoritative actor; renderer cannot spoof it
    })));
  ipcMain.handle('mobileKnowledge:submitClaimReviewDecision', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeClaimReviewService.submitClaimReviewDecision({
      claimId: String((input as { claimId?: string })?.claimId ?? ''),
      decision: (input as { decision?: string })?.decision,
      reasonCode: (input as { reasonCode?: string })?.reasonCode,
      note: (input as { note?: string })?.note,
      editedValue: (input as { editedValue?: string })?.editedValue,
      editedUnit: (input as { editedUnit?: string })?.editedUnit,
      confirm: (input as { confirm?: boolean })?.confirm === true,
      actorId: session.user.id,
    })));
  ipcMain.handle('mobileKnowledge:detectClaimConflict', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeClaimConflictService.detectConflictForClaim({
      claimId: String((input as { claimId?: string })?.claimId ?? ''),
      actorId: session.user.id,
    })));
  ipcMain.handle('mobileKnowledge:resolveClaimConflict', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeClaimConflictService.resolveClaimConflict({
      conflictId: String((input as { conflictId?: string })?.conflictId ?? ''),
      resolution: (input as { resolution?: string })?.resolution,
      winningClaimId: (input as { winningClaimId?: string })?.winningClaimId,
      note: (input as { note?: string })?.note,
      confirm: (input as { confirm?: boolean })?.confirm === true,
      actorId: session.user.id,
    })));
  ipcMain.handle('mobileKnowledge:publishReviewedClaim', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeFactPublishingService.publishReviewedClaim({
      claimId: String((input as { claimId?: string })?.claimId ?? ''),
      confirm: (input as { confirm?: boolean })?.confirm === true,
      actorId: session.user.id,
    })));
  ipcMain.handle('mobileKnowledge:publishReviewedClaimsBatch', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeFactPublishingService.publishReviewedClaimsBatch({
      claimIds: Array.isArray((input as { claimIds?: string[] })?.claimIds) ? (input as { claimIds: string[] }).claimIds : [],
      confirm: (input as { confirm?: boolean })?.confirm === true,
      actorId: session.user.id,
    })));

  // --- MKI-16E: Device Knowledge 360 + Provenance Explorer + Integrity + Assistant Safe Read. ALL read-only
  // (compatibility.view). The service issues SELECT only; there is NO manage/mutation channel in this phase.
  ipcMain.handle('mobileKnowledge:getDeviceKnowledge360', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeProvenanceExplorerService.getDeviceKnowledge360((input ?? {}) as Parameters<MobileKnowledgeProvenanceExplorerService['getDeviceKnowledge360']>[0])));
  ipcMain.handle('mobileKnowledge:getFactProvenanceChain', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeProvenanceExplorerService.getFactProvenanceChain((input ?? {}) as Parameters<MobileKnowledgeProvenanceExplorerService['getFactProvenanceChain']>[0])));
  ipcMain.handle('mobileKnowledge:getClaimEvidenceTrace', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeProvenanceExplorerService.getClaimEvidenceTrace((input ?? {}) as Parameters<MobileKnowledgeProvenanceExplorerService['getClaimEvidenceTrace']>[0])));
  ipcMain.handle('mobileKnowledge:getKnowledgeIntegritySummary', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeProvenanceExplorerService.getKnowledgeIntegritySummary((input ?? {}) as Parameters<MobileKnowledgeProvenanceExplorerService['getKnowledgeIntegritySummary']>[0])));
  ipcMain.handle('mobileKnowledge:getAssistantDeviceFacts', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeProvenanceExplorerService.getAssistantDeviceFacts((input ?? {}) as Parameters<MobileKnowledgeProvenanceExplorerService['getAssistantDeviceFacts']>[0])));

  // --- MKI-16F: legacy numeric fact governance PREVIEW. ALL read-only (compatibility.view). The service issues
  // SELECT only; simulate* returns a projected effect WITHOUT writing. There is NO manage/mutation channel here.
  ipcMain.handle('mobileKnowledge:getNumericLegacyFieldPreview', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeNumericLegacyGovernanceService.getNumericLegacyFieldPreview((input ?? {}) as Parameters<MobileKnowledgeNumericLegacyGovernanceService['getNumericLegacyFieldPreview']>[0])));
  ipcMain.handle('mobileKnowledge:assessNumericLegacyRow', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeNumericLegacyGovernanceService.assessNumericLegacyRow((input ?? {}) as Parameters<MobileKnowledgeNumericLegacyGovernanceService['assessNumericLegacyRow']>[0])));
  ipcMain.handle('mobileKnowledge:getNumericConflictGroups', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeNumericLegacyGovernanceService.getNumericConflictGroups((input ?? {}) as Parameters<MobileKnowledgeNumericLegacyGovernanceService['getNumericConflictGroups']>[0])));
  ipcMain.handle('mobileKnowledge:simulateNumericLifecycleDecision', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeNumericLegacyGovernanceService.simulateNumericLifecycleDecision((input ?? {}) as Parameters<MobileKnowledgeNumericLegacyGovernanceService['simulateNumericLifecycleDecision']>[0])));
  ipcMain.handle('mobileKnowledge:getNumericGovernanceIntegrity', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeNumericLegacyGovernanceService.getNumericGovernanceIntegrity((input ?? {}) as Parameters<MobileKnowledgeNumericLegacyGovernanceService['getNumericGovernanceIntegrity']>[0])));

  // --- MKI-16F-R1: controlled invalid-negative numeric invalidation. preview read-only (view); invalidate is the
  // ONLY write (manage), actor stamped from the session; the renderer sends ONLY profileId/fieldKey/selectedRowId/
  // fingerprints/reasonCode/note/confirm — never actor/table/column/SQL/force/bulk row list.
  ipcMain.handle('mobileKnowledge:previewNumericInvalidation', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeNumericLegacyResolutionService.previewNumericInvalidation((input ?? {}) as Parameters<MobileKnowledgeNumericLegacyResolutionService['previewNumericInvalidation']>[0])));
  ipcMain.handle('mobileKnowledge:invalidateNumericLegacyRow', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeNumericLegacyResolutionService.invalidateNumericLegacyRow({
      profileId: String((input as { profileId?: string })?.profileId ?? ''),
      fieldKey: (input as { fieldKey?: string })?.fieldKey,
      selectedRowId: (input as { selectedRowId?: string })?.selectedRowId,
      destinationFingerprint: (input as { destinationFingerprint?: string })?.destinationFingerprint,
      activeRowsFingerprint: (input as { activeRowsFingerprint?: string })?.activeRowsFingerprint,
      numericAssessmentFingerprint: (input as { numericAssessmentFingerprint?: string })?.numericAssessmentFingerprint,
      sourcePolicyFingerprint: (input as { sourcePolicyFingerprint?: string })?.sourcePolicyFingerprint,
      profileFingerprint: (input as { profileFingerprint?: string })?.profileFingerprint,
      reasonCode: (input as { reasonCode?: string })?.reasonCode,
      note: (input as { note?: string })?.note,
      confirm: (input as { confirm?: boolean })?.confirm === true,
      actorId: session.user.id, // server-authoritative actor; renderer cannot spoof it
    })));

  // --- MKI-16F-R3: governed evidence request workflow. preview/list/get read-only (view); create/transition are
  // manage-gated writes with the actor stamped from the session. Renderer never sends actor/table/column/SQL/status
  // (status arrives as a closed toStatus validated against the legal-transition contract) / source-trust override.
  ipcMain.handle('mobileKnowledge:previewEvidenceRequests', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeEvidenceRequestService.createEvidenceRequestPreview((input ?? {}) as Parameters<MobileKnowledgeEvidenceRequestService['createEvidenceRequestPreview']>[0])));
  ipcMain.handle('mobileKnowledge:listEvidenceRequests', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeEvidenceRequestService.listEvidenceRequests((input ?? {}) as Parameters<MobileKnowledgeEvidenceRequestService['listEvidenceRequests']>[0])));
  ipcMain.handle('mobileKnowledge:getEvidenceRequest', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeEvidenceRequestService.getEvidenceRequest((input ?? {}) as Parameters<MobileKnowledgeEvidenceRequestService['getEvidenceRequest']>[0])));
  // MKI-16F-R3A: read-only circular-evidence detection (a candidate that is the legacy value's own import origin)
  ipcMain.handle('mobileKnowledge:detectCircularEvidence', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeEvidenceRequestService.detectCircularEvidence((input ?? {}) as Parameters<MobileKnowledgeEvidenceRequestService['detectCircularEvidence']>[0])));
  ipcMain.handle('mobileKnowledge:createEvidenceRequest', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeEvidenceRequestService.createEvidenceRequest({
      profileId: String((input as { profileId?: string })?.profileId ?? ''),
      fieldKey: (input as { fieldKey?: string })?.fieldKey,
      semanticGroup: (input as { semanticGroup?: string })?.semanticGroup,
      legacyRowIds: Array.isArray((input as { legacyRowIds?: unknown[] })?.legacyRowIds) ? (input as { legacyRowIds: unknown[] }).legacyRowIds : undefined,
      requestedSourceTier: (input as { requestedSourceTier?: string })?.requestedSourceTier,
      reasonCode: (input as { reasonCode?: string })?.reasonCode,
      note: (input as { note?: string })?.note,
      status: (input as { status?: string })?.status,
      confirm: (input as { confirm?: boolean })?.confirm === true,
      actorId: session.user.id,
    })));
  ipcMain.handle('mobileKnowledge:transitionEvidenceRequest', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeEvidenceRequestService.transitionEvidenceRequest({
      id: String((input as { id?: string })?.id ?? ''),
      toStatus: (input as { toStatus?: string })?.toStatus,
      expectedStatusVersion: typeof (input as { expectedStatusVersion?: number })?.expectedStatusVersion === 'number' ? (input as { expectedStatusVersion: number }).expectedStatusVersion : undefined,
      sourceId: (input as { sourceId?: string })?.sourceId,
      rawDocumentId: (input as { rawDocumentId?: string })?.rawDocumentId,
      claimId: (input as { claimId?: string })?.claimId,
      resolvedBy: (input as { resolvedBy?: string })?.resolvedBy,
      cancellationReason: (input as { cancellationReason?: string })?.cancellationReason,
      note: (input as { note?: string })?.note,
      confirm: (input as { confirm?: boolean })?.confirm === true,
      actorId: session.user.id,
    })));

  // --- MKI-16K: governed acquisition readiness & controlled import PREVIEW. ALL read-only (compatibility.view). No
  // live import — the renderer sends only a fileId (resolved from a server-side allowlist), never a path.
  ipcMain.handle('mobileKnowledge:listLocalKnowledgeFiles', withPermission('compatibility.view', () =>
    mobileKnowledgeAcquisitionReadinessService.listLocalKnowledgeFiles()));
  ipcMain.handle('mobileKnowledge:previewKnowledgeAcquisition', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeAcquisitionReadinessService.previewKnowledgeAcquisition((input ?? {}) as Parameters<MobileKnowledgeAcquisitionReadinessService['previewKnowledgeAcquisition']>[0])));
  ipcMain.handle('mobileKnowledge:getEvidenceRequestFileMatches', withPermission('compatibility.view', () =>
    mobileKnowledgeAcquisitionReadinessService.getEvidenceRequestFileMatches()));

  // --- MKI-16L: evidence-aware assistant answers. ALL read-only (compatibility.view). Answers ONLY from governed
  // current facts + citations; never invents, never falls back to legacy/candidate/historical, executes nothing.
  {
    type AS = MobileKnowledgeAssistantService;
    const asvc = mobileKnowledgeAssistantService;
    const q = (input: unknown) => (input ?? {}) as Parameters<AS['answerDeviceKnowledgeQuestion']>[0];
    ipcMain.handle('mobileKnowledge:answerDeviceKnowledgeQuestion', withPermission('compatibility.view', (_session, input) => asvc.answerDeviceKnowledgeQuestion(q(input))));
    ipcMain.handle('mobileKnowledge:answerKnowledgeFieldQuestion', withPermission('compatibility.view', (_session, input) => asvc.answerFieldQuestion(q(input))));
    ipcMain.handle('mobileKnowledge:explainKnowledgeFactSource', withPermission('compatibility.view', (_session, input) => asvc.explainFactSource(q(input))));
    ipcMain.handle('mobileKnowledge:explainKnowledgeFactGovernance', withPermission('compatibility.view', (_session, input) => asvc.explainFactGovernance(q(input))));
    ipcMain.handle('mobileKnowledge:listMissingDeviceKnowledge', withPermission('compatibility.view', (_session, input) => asvc.listMissingKnowledge(q(input))));
    ipcMain.handle('mobileKnowledge:summarizeDeviceKnowledgeConflicts', withPermission('compatibility.view', (_session, input) => asvc.summarizeDeviceConflicts(q(input))));
    ipcMain.handle('mobileKnowledge:getKnowledgeFactHistoryAnswer', withPermission('compatibility.view', (_session, input) => asvc.getFactHistoryAnswer(q(input))));
    ipcMain.handle('mobileKnowledge:assessKnowledgeAccessoryCompatibility', withPermission('compatibility.view', (_session, input) => asvc.assessAccessoryCompatibility(q(input))));
    ipcMain.handle('mobileKnowledge:explainKnowledgeAcquisitionBlocker', withPermission('compatibility.view', (_session, input) => asvc.explainAcquisitionBlocker(q(input))));
  }

  // --- MKI-16M_PREVIEW: governed semantic search & embeddings READINESS/PREVIEW. ALL read-only (compatibility.view).
  // No model download, no Ollama call, no vector generation, no write into mk_embeddings — preview/simulation only.
  {
    type SR = MobileKnowledgeSemanticReadinessService;
    const ss = mobileKnowledgeSemanticReadinessService;
    const q = (input: unknown) => (input ?? {}) as Parameters<SR['previewEmbeddableText']>[0];
    ipcMain.handle('mobileKnowledge:getSemanticSearchReadiness', withPermission('compatibility.view', () => ss.getSemanticSearchReadiness()));
    ipcMain.handle('mobileKnowledge:getEmbeddingModelReadiness', withPermission('compatibility.view', () => ss.getEmbeddingModelReadiness()));
    ipcMain.handle('mobileKnowledge:listEmbeddableKnowledgeEntities', withPermission('compatibility.view', (_session, input) => ss.listEmbeddableKnowledgeEntities((input ?? {}) as Parameters<SR['listEmbeddableKnowledgeEntities']>[0])));
    ipcMain.handle('mobileKnowledge:previewEmbeddableText', withPermission('compatibility.view', (_session, input) => ss.previewEmbeddableText(q(input))));
    ipcMain.handle('mobileKnowledge:previewKnowledgeChunks', withPermission('compatibility.view', (_session, input) => ss.previewKnowledgeChunks(q(input))));
    ipcMain.handle('mobileKnowledge:previewEmbeddingGeneration', withPermission('compatibility.view', (_session, input) => ss.previewEmbeddingGeneration((input ?? {}) as Parameters<SR['previewEmbeddingGeneration']>[0])));
    ipcMain.handle('mobileKnowledge:simulateSemanticKnowledgeSearch', withPermission('compatibility.view', (_session, input) => ss.simulateSemanticKnowledgeSearch((input ?? {}) as Parameters<SR['simulateSemanticKnowledgeSearch']>[0])));
    ipcMain.handle('mobileKnowledge:getEmbeddingIntegrityPreview', withPermission('compatibility.view', () => ss.getEmbeddingIntegrityPreview()));
  }

  // --- MKI-16N: governed semantic retrieval, hybrid search & assistant routing. ALL read-only (compatibility.view).
  // Reads the EXISTING embeddings only; embeds the query in memory (localhost); the FINAL answer is MKI-16L-governed.
  {
    type RS = MobileKnowledgeSemanticRetrievalService;
    const rs = mobileKnowledgeSemanticRetrievalService;
    const q = (input: unknown) => (input ?? {}) as Parameters<RS['searchGovernedKnowledge']>[0];
    ipcMain.handle('mobileKnowledge:searchGovernedKnowledge', withPermission('compatibility.view', (_session, input) => rs.searchGovernedKnowledge(q(input))));
    ipcMain.handle('mobileKnowledge:searchGovernedKnowledgeLexical', withPermission('compatibility.view', (_session, input) => rs.searchGovernedKnowledgeLexical(q(input))));
    ipcMain.handle('mobileKnowledge:searchGovernedKnowledgeSemantic', withPermission('compatibility.view', (_session, input) => rs.searchGovernedKnowledgeSemantic(q(input))));
    ipcMain.handle('mobileKnowledge:searchGovernedKnowledgeHybrid', withPermission('compatibility.view', (_session, input) => rs.searchGovernedKnowledgeHybrid(q(input))));
    ipcMain.handle('mobileKnowledge:getSemanticSearchHealth', withPermission('compatibility.view', () => rs.getSemanticSearchHealth()));
    ipcMain.handle('mobileKnowledge:answerKnowledgeQuestionWithRetrieval', withPermission('compatibility.view', (_session, input) => rs.searchThenAnswerDeviceKnowledgeQuestion(q(input))));
  }

  // --- MKI-16O: semantic corpus expansion GOVERNANCE. ALL read-only (compatibility.view). Preview/classification
  // only — no embeddings, no admission, no source/entity approval, no write, no migration.
  {
    type CG = MobileKnowledgeCorpusGovernanceService;
    const cg = mobileKnowledgeCorpusGovernanceService;
    ipcMain.handle('mobileKnowledge:getSemanticCorpusSummary', withPermission('compatibility.view', () => cg.getSemanticCorpusSummary()));
    ipcMain.handle('mobileKnowledge:listSemanticCorpusEntities', withPermission('compatibility.view', () => cg.listSemanticCorpusEntities()));
    ipcMain.handle('mobileKnowledge:listSemanticCorpusCandidates', withPermission('compatibility.view', () => cg.listSemanticCorpusCandidates()));
    ipcMain.handle('mobileKnowledge:getCorpusAdmissionDecision', withPermission('compatibility.view', (_session, input) => cg.getCorpusAdmissionDecision((input ?? {}) as Parameters<CG['getCorpusAdmissionDecision']>[0])));
    ipcMain.handle('mobileKnowledge:previewSemanticCorpusExpansion', withPermission('compatibility.view', () => cg.previewSemanticCorpusExpansion()));
    ipcMain.handle('mobileKnowledge:getSemanticCorpusCapacity', withPermission('compatibility.view', () => cg.getSemanticCorpusCapacity()));
    ipcMain.handle('mobileKnowledge:getSemanticChunkingReadiness', withPermission('compatibility.view', () => cg.getSemanticChunkingReadiness()));
    ipcMain.handle('mobileKnowledge:getSemanticIndexReadiness', withPermission('compatibility.view', () => cg.getSemanticIndexReadiness()));
    ipcMain.handle('mobileKnowledge:getSemanticCorpusVersion', withPermission('compatibility.view', () => cg.getSemanticCorpusVersion()));
    ipcMain.handle('mobileKnowledge:getSemanticCorpusRiskMatrix', withPermission('compatibility.view', () => cg.getSemanticCorpusRiskMatrix()));
  }

  // --- MKI-16P: trusted source acquisition & evidence intake READINESS. ALL read-only (compatibility.view). Preview/
  // assessment only — no source/document/claim creation, no evidence transition, no network, no write, no migration.
  {
    type EI = MobileKnowledgeEvidenceIntakeReadinessService;
    const ei = mobileKnowledgeEvidenceIntakeReadinessService;
    ipcMain.handle('mobileKnowledge:listTrustedSourceCandidates', withPermission('compatibility.view', () => ei.listTrustedSourceCandidates()));
    ipcMain.handle('mobileKnowledge:getTrustedSourceCandidateAssessment', withPermission('compatibility.view', (_session, input) => ei.getTrustedSourceCandidateAssessment((input ?? {}) as Parameters<EI['getTrustedSourceCandidateAssessment']>[0])));
    ipcMain.handle('mobileKnowledge:getSourceAuthorityAssessment', withPermission('compatibility.view', (_session, input) => ei.getSourceAuthorityAssessment((input ?? {}) as Parameters<EI['getSourceAuthorityAssessment']>[0])));
    ipcMain.handle('mobileKnowledge:getSourceScopeAssessment', withPermission('compatibility.view', (_session, input) => ei.getSourceScopeAssessment((input ?? {}) as Parameters<EI['getSourceScopeAssessment']>[0])));
    ipcMain.handle('mobileKnowledge:listEvidenceDocumentCandidates', withPermission('compatibility.view', () => ei.listEvidenceDocumentCandidates()));
    ipcMain.handle('mobileKnowledge:getEvidenceDocumentAssessment', withPermission('compatibility.view', (_session, input) => ei.getEvidenceDocumentAssessment((input ?? {}) as Parameters<EI['getEvidenceDocumentAssessment']>[0])));
    ipcMain.handle('mobileKnowledge:matchDocumentsToEvidenceRequests', withPermission('compatibility.view', () => ei.matchDocumentsToEvidenceRequests()));
    ipcMain.handle('mobileKnowledge:previewGovernedEvidenceIntake', withPermission('compatibility.view', (_session, input) => ei.previewGovernedEvidenceIntake((input ?? {}) as Parameters<EI['previewGovernedEvidenceIntake']>[0])));
    ipcMain.handle('mobileKnowledge:getEvidenceIntakeReadiness', withPermission('compatibility.view', () => ei.getEvidenceIntakeReadiness()));
    ipcMain.handle('mobileKnowledge:getEvidenceIntakeRiskSummary', withPermission('compatibility.view', () => ei.getEvidenceIntakeRiskSummary()));
  }

  // --- MKI-16J: governed field catalog (registry/readiness). ALL read-only (compatibility.view). Pure, no writes.
  ipcMain.handle('mobileKnowledge:getFieldCatalog', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeFieldCatalogService.getFieldCatalog((input ?? {}) as Parameters<MobileKnowledgeFieldCatalogService['getFieldCatalog']>[0])));
  ipcMain.handle('mobileKnowledge:getFieldGroups', withPermission('compatibility.view', () =>
    mobileKnowledgeFieldCatalogService.getFieldGroups()));
  ipcMain.handle('mobileKnowledge:getFieldCoverageSummary', withPermission('compatibility.view', () =>
    mobileKnowledgeFieldCatalogService.getFieldCoverageSummary()));
  ipcMain.handle('mobileKnowledge:getCatalogField', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeFieldCatalogService.getCatalogField((input ?? {}) as Parameters<MobileKnowledgeFieldCatalogService['getCatalogField']>[0])));
  ipcMain.handle('mobileKnowledge:resolveFieldKey', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeFieldCatalogService.resolveKey((input ?? {}) as Parameters<MobileKnowledgeFieldCatalogService['resolveKey']>[0])));
  ipcMain.handle('mobileKnowledge:validateCatalogFieldValue', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeFieldCatalogService.validateFieldValue((input ?? {}) as Parameters<MobileKnowledgeFieldCatalogService['validateFieldValue']>[0])));

  // --- MKI-16I: unified knowledge conflict center. ALL read-only (compatibility.view). No execute/manage channel.
  ipcMain.handle('mobileKnowledge:listKnowledgeConflicts', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeConflictCenterService.listUnifiedConflicts((input ?? {}) as Parameters<MobileKnowledgeConflictCenterService['listUnifiedConflicts']>[0])));
  ipcMain.handle('mobileKnowledge:getKnowledgeConflict', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeConflictCenterService.getUnifiedConflict((input ?? {}) as Parameters<MobileKnowledgeConflictCenterService['getUnifiedConflict']>[0])));
  ipcMain.handle('mobileKnowledge:getKnowledgeConflictSummary', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeConflictCenterService.getConflictSummary((input ?? {}) as Parameters<MobileKnowledgeConflictCenterService['getConflictSummary']>[0])));
  ipcMain.handle('mobileKnowledge:getKnowledgeConflictCounts', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeConflictCenterService.getConflictCounts((input ?? {}) as Parameters<MobileKnowledgeConflictCenterService['getConflictCounts']>[0])));
  ipcMain.handle('mobileKnowledge:getKnowledgeConflictTimeline', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeConflictCenterService.getConflictTimeline((input ?? {}) as Parameters<MobileKnowledgeConflictCenterService['getConflictTimeline']>[0])));
  ipcMain.handle('mobileKnowledge:getKnowledgeConflictPreviewRoute', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeConflictCenterService.getConflictPreviewRoute((input ?? {}) as Parameters<MobileKnowledgeConflictCenterService['getConflictPreviewRoute']>[0])));

  // --- MKI-16H: provenance versioning / supersession / integrity / simulator. ALL read-only (compatibility.view).
  // simulate* projects the v1->v2 effect WITHOUT writing. There is NO execute/manage channel in this phase.
  ipcMain.handle('mobileKnowledge:getFactVersionChain', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeProvenanceVersioningService.getFactVersionChain((input ?? {}) as Parameters<MobileKnowledgeProvenanceVersioningService['getFactVersionChain']>[0])));
  ipcMain.handle('mobileKnowledge:getFactSupersessionGraph', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeProvenanceVersioningService.getFactSupersessionGraph((input ?? {}) as Parameters<MobileKnowledgeProvenanceVersioningService['getFactSupersessionGraph']>[0])));
  ipcMain.handle('mobileKnowledge:getFactVersionComparison', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeProvenanceVersioningService.getFactVersionComparison((input ?? {}) as Parameters<MobileKnowledgeProvenanceVersioningService['getFactVersionComparison']>[0])));
  ipcMain.handle('mobileKnowledge:getProvenanceIntegritySummary', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeProvenanceVersioningService.getProvenanceIntegritySummary((input ?? {}) as Parameters<MobileKnowledgeProvenanceVersioningService['getProvenanceIntegritySummary']>[0])));
  ipcMain.handle('mobileKnowledge:simulateFactSupersession', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeProvenanceVersioningService.simulateFactSupersession((input ?? {}) as Parameters<MobileKnowledgeProvenanceVersioningService['simulateFactSupersession']>[0])));

  // --- MKI-16G: protected source replacement PREVIEW. Read-only (compatibility.view). No live replacement/write.
  ipcMain.handle('mobileKnowledge:previewProtectedReplacement', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeProtectedSourceReplacementService.previewProtectedReplacement((input ?? {}) as Parameters<MobileKnowledgeProtectedSourceReplacementService['previewProtectedReplacement']>[0])));

  // --- MKI-16F-R2: semantic classification of legacy numeric facts. Read-only (compatibility.view). No write.
  ipcMain.handle('mobileKnowledge:getNumericSemanticClassification', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeNumericSemanticClassificationService.getNumericSemanticClassification((input ?? {}) as Parameters<MobileKnowledgeNumericSemanticClassificationService['getNumericSemanticClassification']>[0])));

  // --- MKI-13A: Supplier Data Quality Dashboard. All read-only (compatibility.view); no approve/manage channel.
  ipcMain.handle('mobileKnowledge:getSupplierQualityDashboard', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeSupplierQualityDashboardService.getSupplierQualityDashboard((input ?? {}) as Parameters<MobileKnowledgeSupplierQualityDashboardService['getSupplierQualityDashboard']>[0])));
  ipcMain.handle('mobileKnowledge:getSupplierTemplateQualitySummary', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeSupplierQualityDashboardService.getSupplierTemplateQualitySummary((input ?? {}) as Parameters<MobileKnowledgeSupplierQualityDashboardService['getSupplierTemplateQualitySummary']>[0])));
  ipcMain.handle('mobileKnowledge:getSupplierConflictSummary', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeSupplierQualityDashboardService.getSupplierConflictSummary((input ?? {}) as Parameters<MobileKnowledgeSupplierQualityDashboardService['getSupplierConflictSummary']>[0])));

  // --- MKI-11A: Supplier Onboarding & Field Mapping Wizard. list/get/analyze gated by compatibility.view;
  // create/update/deactivate/approve gated by compatibility.manage with the actor stamped from the session. The
  // service writes only the three MKI-11A onboarding tables; approve routes through the MKI-10B/MKI-9D path.
  ipcMain.handle('mobileKnowledge:listSourceSuppliers', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeSupplierOnboardingService.listSupplierProfiles((input ?? {}) as Parameters<MobileKnowledgeSupplierOnboardingService['listSupplierProfiles']>[0])));
  ipcMain.handle('mobileKnowledge:getSourceSupplier', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeSupplierOnboardingService.getSupplierProfile(String((input as { id?: string })?.id ?? ''))));
  ipcMain.handle('mobileKnowledge:createSourceSupplier', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeSupplierOnboardingService.createSupplierProfile({ ...((input ?? {}) as Parameters<MobileKnowledgeSupplierOnboardingService['createSupplierProfile']>[0]), actorId: session.user.id })));
  ipcMain.handle('mobileKnowledge:updateSourceSupplier', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeSupplierOnboardingService.updateSupplierProfile({ ...((input ?? {}) as Parameters<MobileKnowledgeSupplierOnboardingService['updateSupplierProfile']>[0]), actorId: session.user.id })));
  ipcMain.handle('mobileKnowledge:listSourceMappingTemplates', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeSupplierOnboardingService.listMappingTemplates((input ?? {}) as Parameters<MobileKnowledgeSupplierOnboardingService['listMappingTemplates']>[0])));
  ipcMain.handle('mobileKnowledge:getSourceMappingTemplate', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeSupplierOnboardingService.getMappingTemplate(String((input as { id?: string })?.id ?? ''))));
  ipcMain.handle('mobileKnowledge:createSourceMappingTemplate', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeSupplierOnboardingService.createMappingTemplate({ ...((input ?? {}) as Parameters<MobileKnowledgeSupplierOnboardingService['createMappingTemplate']>[0]), actorId: session.user.id })));
  ipcMain.handle('mobileKnowledge:updateSourceMappingTemplate', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeSupplierOnboardingService.updateMappingTemplate({ ...((input ?? {}) as Parameters<MobileKnowledgeSupplierOnboardingService['updateMappingTemplate']>[0]), actorId: session.user.id })));
  ipcMain.handle('mobileKnowledge:deactivateSourceMappingTemplate', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeSupplierOnboardingService.deactivateMappingTemplate({ ...((input ?? {}) as Parameters<MobileKnowledgeSupplierOnboardingService['deactivateMappingTemplate']>[0]), actorId: session.user.id })));
  ipcMain.handle('mobileKnowledge:analyzeSourceWithTemplate', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeSupplierOnboardingService.analyzeWithTemplate((input ?? {}) as Parameters<MobileKnowledgeSupplierOnboardingService['analyzeWithTemplate']>[0])));
  // MKI-12A: read-only quality report (analyze + data-quality metrics). Writes nothing.
  ipcMain.handle('mobileKnowledge:getSupplierQualityReport', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeSupplierOnboardingService.analyzeWithTemplateQuality((input ?? {}) as Parameters<MobileKnowledgeSupplierOnboardingService['analyzeWithTemplateQuality']>[0])));
  ipcMain.handle('mobileKnowledge:approveSourceWithTemplateRoute', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeSupplierOnboardingService.approveWithTemplateRoute({
      ...((input ?? {}) as Omit<Parameters<MobileKnowledgeSupplierOnboardingService['approveWithTemplateRoute']>[0], 'actorId'>),
      actorId: session.user.id, // server-authoritative actor; renderer cannot spoof it
    })));

  // --- MKI-10B_FULL: Source Acquisition analyzer channels. analyze/get/reject are read-only preview
  // (compatibility.view) and persist nothing; approve (compatibility.manage) stamps the actor from the session and
  // delegates persistence to the MKI-9D importer inside the service. No direct SQL, no products/stock/price/POS.
  ipcMain.handle('mobileKnowledge:analyzeSourceAcquisition', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeSourceAcquisitionService.analyzeSourceAsync((input ?? {}) as Parameters<MobileKnowledgeSourceAcquisitionService['analyzeSourceAsync']>[0])));

  ipcMain.handle('mobileKnowledge:getSourceAcquisitionSession', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeSourceAcquisitionService.getSourceAcquisitionSession(String((input as { sessionId?: string })?.sessionId ?? ''))));

  ipcMain.handle('mobileKnowledge:rejectSourceAcquisitionSession', withPermission('compatibility.view', (_session, input) =>
    mobileKnowledgeSourceAcquisitionService.rejectSourceAcquisitionSession((input ?? {}) as Parameters<MobileKnowledgeSourceAcquisitionService['rejectSourceAcquisitionSession']>[0])));

  ipcMain.handle('mobileKnowledge:approveSourceAcquisitionRoute', withPermission('compatibility.manage', (session, input) =>
    mobileKnowledgeSourceAcquisitionService.approveSourceAcquisitionRoute({
      ...((input ?? {}) as Omit<Parameters<MobileKnowledgeSourceAcquisitionService['approveSourceAcquisitionRoute']>[0], 'actorId'>),
      actorId: session.user.id, // server-authoritative actor; renderer cannot spoof it
    })));

  // --- MKI-8F4: read-only compatibility bridge (compatibility.view). Requires mobileProfileId OR deviceModelId;
  // delegates to the SELECT-only MobileKnowledgeCompatibilityBridgeService. No writes, no products/stock/price,
  // no POS, no compatibility manage/approve/import. This is the ONLY accessory-compatibility channel — read-only.
  ipcMain.handle('mobileKnowledge:getCompatibleAccessories', withPermission('compatibility.view', (_session, input) => {
    const req = (input ?? {}) as {
      mobileProfileId?: string; deviceModelId?: string; includeUniversal?: boolean;
      includeRepairParts?: boolean; includeGraphEdges?: boolean; approvalState?: 'approved'; limit?: number;
    };
    if (req.mobileProfileId) {
      return mobileKnowledgeCompatibilityBridgeService.getCompatibleAccessoriesForMobileProfile(
        req as Parameters<MobileKnowledgeCompatibilityBridgeService['getCompatibleAccessoriesForMobileProfile']>[0]);
    }
    if (req.deviceModelId) {
      return mobileKnowledgeCompatibilityBridgeService.getCompatibleAccessoriesForDeviceModel(
        req as Parameters<MobileKnowledgeCompatibilityBridgeService['getCompatibleAccessoriesForDeviceModel']>[0]);
    }
    throw new Error('mobileKnowledge:getCompatibleAccessories requires mobileProfileId or deviceModelId');
  }));

  // --- MKI-9F: read-only accessory MATCHING channels (compatibility.view). Each requires a non-empty
  // mobileDeviceProfileId, delegates to the SELECT-only MobileKnowledgeAccessoryMatchingService, and accepts NO
  // approve/import/write flags. governed compatibility is produced ONLY by Compatibility Studio inside the service;
  // these channels never mutate products/stock/price/POS and never touch messaging/marketing surfaces.
  ipcMain.handle('mobileKnowledge:getAccessoryMatches', withPermission('compatibility.view', (_session, input) => {
    const req = (input ?? {}) as Parameters<MobileKnowledgeAccessoryMatchingService['getAccessoryMatchesForMobileProfile']>[0];
    const id = typeof req.mobileDeviceProfileId === 'string' ? req.mobileDeviceProfileId.trim() : '';
    if (!id) throw new Error('mobileKnowledge:getAccessoryMatches requires a non-empty mobileDeviceProfileId');
    return mobileKnowledgeAccessoryMatchingService.getAccessoryMatchesForMobileProfile({ ...req, mobileDeviceProfileId: id });
  }));

  ipcMain.handle('mobileKnowledge:getAccessoryMatchingSummary', withPermission('compatibility.view', (_session, input) => {
    const req = (input ?? {}) as Parameters<MobileKnowledgeAccessoryMatchingService['getAccessoryMatchingSummaryForMobileProfile']>[0];
    const id = typeof req.mobileDeviceProfileId === 'string' ? req.mobileDeviceProfileId.trim() : '';
    if (!id) throw new Error('mobileKnowledge:getAccessoryMatchingSummary requires a non-empty mobileDeviceProfileId');
    return mobileKnowledgeAccessoryMatchingService.getAccessoryMatchingSummaryForMobileProfile({ ...req, mobileDeviceProfileId: id });
  }));

  ipcMain.handle('mobileKnowledge:explainAccessoryMatch', withPermission('compatibility.view', (_session, input) => {
    const req = (input ?? {}) as Parameters<MobileKnowledgeAccessoryMatchingService['explainAccessoryMatch']>[0];
    const id = typeof req.mobileDeviceProfileId === 'string' ? req.mobileDeviceProfileId.trim() : '';
    if (!id) throw new Error('mobileKnowledge:explainAccessoryMatch requires a non-empty mobileDeviceProfileId');
    return mobileKnowledgeAccessoryMatchingService.explainAccessoryMatch({ ...req, mobileDeviceProfileId: id });
  }));
}
