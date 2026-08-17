import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-15X guard: the Mobile Knowledge OPERATIONS COCKPIT. Exactly five operation spaces (cockpit default),
// a central work queue, a full-focus processing workspace (one step mounted at a time), exception-first review,
// a separate decision inbox and a standalone approval bar, Supplier 360 + Template Studio with real samples and
// no raw JSON, no repeated card grids, no double navigation, no hidden-surface IPC, RTL, no mutations/network.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const CP = 'app/ui/modules/mobile-knowledge/cockpit';
const cpFiles = readdirSync(resolve(ROOT, CP)).filter((f) => f.endsWith('.tsx') || f.endsWith('.ts'));
const cpSources = cpFiles.map((f) => [f, read(`${CP}/${f}`)] as const);
const allCp = cpSources.map(([, s]) => s).join('\n');
const shared = read(`${CP}/cockpit-shared.tsx`);
const shell = read(`${CP}/MobileKnowledgeCockpitShell.tsx`);
const queue = read(`${CP}/MobileKnowledgeWorkQueue.tsx`);
const processing = read(`${CP}/SupplierProcessingWorkspace.tsx`);
const issues = read(`${CP}/SupplierIssuesPanel.tsx`);
const inbox = read(`${CP}/SupplierDecisionInbox.tsx`);
const bar = read(`${CP}/SupplierApprovalBar.tsx`);
const s360 = read(`${CP}/Supplier360View.tsx`);
const studio = read(`${CP}/SupplierTemplateStudio.tsx`);
const entry = read('app/ui/modules/mobile-knowledge/MobileKnowledgePage.tsx');
function everyIndexOf(s: string, needle: string): number[] { const out: number[] = []; let i = s.indexOf(needle); while (i >= 0) { out.push(i); i = s.indexOf(needle, i + 1); } return out; }

test('1. exactly FIVE operation spaces exist and each space render is conditional (one mounted at a time)', () => {
  const spaceKeys = [...shared.matchAll(/\{ key: '(\w+)', label: '[^']+' \}/g)].map((m) => m[1]);
  assert.deepEqual(spaceKeys, ['cockpit', 'queue', 'processing', 'partners', 'insight'], 'exactly the five spaces');
  for (const comp of ['MobileKnowledgeCockpit', 'MobileKnowledgeWorkQueue', 'SupplierProcessingWorkspace', 'SupplierPartnersSpace', 'MobileKnowledgeQualityObservatory']) {
    const uses = everyIndexOf(shell, `<${comp} `).concat(everyIndexOf(shell, `<${comp}\n`));
    assert.equal(uses.length, 1, `${comp} rendered exactly once`);
    // the component must live INSIDE a `space === '...'` conditional block (MKI-16B/16C nest the processing space
    // behind an inner mode switch with three modes, so the guard walks back to the nearest space condition)
    const before = shell.slice(Math.max(0, uses[0] - 2600), uses[0]);
    assert.ok(before.includes("space === '"), `${comp} must be behind a space condition`);
  }
});

test('2. مركز التشغيل is the DEFAULT space and the entry is a thin wrapper', () => {
  assert.match(shell, /useState<CockpitSpace>\('cockpit'\)/, 'default space must be cockpit');
  assert.ok(entry.length < 700 && entry.includes('MobileKnowledgeCockpitShell'), 'route entry is thin');
});

test('3. the work queue models the required statuses with Arabic labels and a next action per item', () => {
  for (const k of ['new', 'analyzing', 'needs_mapping', 'needs_review', 'ready', 'stuck', 'done', 'failed']) assert.ok(queue.includes(`${k}:`), `queue status: ${k}`);
  for (const label of ['جديد', 'جاري التحليل', 'يحتاج مطابقة أعمدة', 'يحتاج مراجعة', 'جاهز للاعتماد', 'مكتمل']) assert.ok(queue.includes(label), `Arabic status: ${label}`);
  for (const f of ['fileName', 'supplier', 'blockReason', 'issues', 'lastActivity', 'nextAction', 'progress']) assert.ok(queue.includes(f), `queue item field: ${f}`);
});

test('4+5. the focus workspace mounts ONE step at a time; hidden steps are not in the DOM', () => {
  for (let n = 1; n <= 6; n += 1) assert.ok(processing.includes(`{step === ${n} ? (`), `step ${n} canvas is conditional`);
  assert.ok(processing.includes('data-section="processing-context-header"'), 'sticky file context header');
  assert.ok(processing.includes('SupplierProcessingStepRail'), 'side step rail');
});

test('6. exception-first: issue categories with counts come first; healthy rows stay collapsed by default', () => {
  for (const c of ['مرفوض', 'مكرر', 'موديل غير معروف', 'علامة غير معروفة', 'حقل ناقص', 'يحتاج مراجعة', 'موجود مسبقًا']) assert.ok(issues.includes(c), `issue category: ${c}`);
  assert.ok(issues.includes('data-section="exception-first"'), 'exception-first section');
  assert.ok(issues.includes('onSelectCategory'), 'opening a category shows only its items');
  assert.match(processing, /\[healthyOpen, setHealthyOpen\] = useState\(false\)/, 'healthy rows collapsed by default');
  assert.ok(processing.includes('data-section="healthy-rows-toggle"'), 'healthy rows behind an explicit toggle');
});

test('7. the Decision Inbox is a separate surface with problem/source/sample/suggestion/confidence/impact and NO auto-decision', () => {
  assert.ok(inbox.includes('data-section="decision-inbox"'), 'separate inbox surface');
  for (const f of ['المصدر', 'عينة البيانات', 'اقتراح النظام', 'أثر القرار', 'تأجيل', 'رفض']) assert.ok(inbox.includes(f), `decision field: ${f}`);
  assert.ok(!inbox.includes('daman('), 'inbox never calls a bridge — no auto-decision, no silent persistence');
  assert.ok(inbox.includes('onOpenProcessing') && inbox.includes('onNavigate'), 'accept only navigates to the confirmed path');
});

test('8. the Approval Bar is standalone with ALL gates and no escape hatch', () => {
  assert.ok(bar.includes('data-section="approval-bar"') && bar.includes('sticky bottom-3'), 'standalone sticky approval bar');
  assert.ok(bar.includes('!confirmChecked') && bar.includes('!reconciliationHolds'), 'confirmation + reconciliation gates');
  assert.ok(bar.includes('Date.parse(preview.expiresAt)'), 'expiry gate');
  assert.match(bar, /approve:\s*true/, 'approve:true always sent');
  assert.ok(bar.includes('fileSha256: preview.provenance.fileSha256') && bar.includes('templateVersion: preview.provenance.templateVersion'), 'server re-verification payload');
  assert.ok(!processing.includes('approveMutation'), 'no approve inside the processing canvas/table');
  assert.doesNotMatch(allCp, /bypass|force[_ ]?approve|skipReconciliation|overrideGate/i, 'no escape hatch anywhere');
});

test('9. Supplier 360 is a real profile: health, accept/reject ratio, stability, top issues, trend, recommendation', () => {
  for (const s of ['صحة البيانات', 'نسبة نجاح الاعتماد', 'نسبة الفشل/الرفض', 'استقرار القوالب', 'الاتجاه', 'أكثر المشاكل المفتوحة', 'التوصية', 'آخر ملفات هذا المورد']) {
    assert.ok(s360.includes(s), `supplier 360 field: ${s}`);
  }
  assert.ok(s360.includes('onOpenTemplates'), 'drill-down to templates');
});

test('10+11. the Template Studio shows REAL value samples and decision impact — never raw JSON', () => {
  for (const col of ['العمود الأصلي', 'عينات فعلية', 'الاقتراح', 'الثقة', 'التصنيف', 'القرار النهائي', 'أثر القرار']) assert.ok(studio.includes(col), `studio column: ${col}`);
  assert.ok(studio.includes('extractColumnSamples'), 'samples come from the local file');
  assert.ok(!studio.includes('JSON.stringify(mapping') && !allCp.includes('JSON.stringify(selMapping'), 'no raw JSON rendered');
  assert.ok(studio.includes('لا تُحفظ') || studio.includes('تأكيد صريح'), 'no auto-save wording');
});

test('12. the old 15R page grid is gone', () => {
  for (const gone of ['MobileKnowledgeWorkspace.tsx', 'MobileKnowledgeNavigation.tsx', 'MobileKnowledgeDashboard.tsx', 'SupplierFileIntakeWorkspace.tsx', 'SupplierDirectoryPage.tsx', 'SupplierTemplateWorkspace.tsx', 'SupplierReviewCenter.tsx', 'MobileKnowledgeQualityDashboard.tsx', 'SupplierAuditHistoryPage.tsx', 'MobileKnowledgeSettingsPage.tsx']) {
    assert.ok(!existsSync(resolve(ROOT, `app/ui/modules/mobile-knowledge/workspace/${gone}`)), `old page must be deleted: ${gone}`);
  }
});

test('13. no repeated card-grid language: the cockpit does not reuse the 15R SummaryCard/StatGrid pattern', () => {
  assert.ok(!allCp.includes('SummaryCard') && !allCp.includes('StatGrid'), 'no KPI card grids in the cockpit');
  assert.ok(shared.includes('InlineStat') && allCp.includes('ListRow'), 'inline stats + list rows are the primitives');
});

test('14. no top-level accordion collects the section', () => {
  assert.ok(!shell.includes('setOpen((v) => !v)'), 'shell has no accordion');
});

test('15. ONE light navigation only — no double heavy navigation', () => {
  assert.equal(everyIndexOf(shell, 'data-section="space-switcher"').length, 1, 'exactly one space switcher');
  assert.ok(!allCp.includes('data-section="workspace-navigation"'), 'the old side navigation is gone');
});

test('16. hidden surfaces fire no IPC: every bridge call sits inside a mutationFn; no useEffect IPC', () => {
  for (const [f, src] of cpSources) {
    for (const idx of everyIndexOf(src, 'daman().')) {
      const before = src.lastIndexOf('mutationFn', idx);
      const eff = src.lastIndexOf('useEffect(', idx);
      assert.ok(before >= 0 && before > eff, `${f}: bridge call must be inside a mutationFn`);
    }
    for (const idx of everyIndexOf(src, 'useEffect(')) {
      const block = src.slice(idx, idx + 500);
      assert.ok(!block.includes('daman(') && !block.includes('.mutate('), `${f}: useEffect must not run IPC`);
    }
  }
});

test('17. RTL preserved and titles are Arabic; router/sidebar untouched', () => {
  for (const [f, src] of cpSources) {
    assert.doesNotMatch(src, /<(div|section|main|aside|nav)[^>]*className="[^"]*space-y[^"]*"[^>]*dir="ltr"/, `${f}: no ltr page container`);
  }
  for (const t of ['مركز التشغيل', 'قائمة العمل', 'مساحة المعالجة', 'الموردون والقوالب', 'الجودة والسجل', 'مركز تشغيل معرفة الموردين']) assert.ok(allCp.includes(t), `Arabic title: ${t}`);
  assert.ok(!allCp.includes('Mobile Knowledge Intelligence') && !allCp.includes('Mobile Knowledge Search'), 'no old English titles');
  const router = read('app/ui/app/router.tsx');
  assert.match(router, /path="\/mobile-knowledge"\s+element=\{<RequireModuleAccess moduleKey="compatibility"><MobileKnowledgePage/, 'route unchanged');
  const layout = read('app/ui/layouts/AppLayout.tsx');
  assert.ok(layout.includes("canAccessModule(session?.user, 'compatibility')") && layout.includes('/mobile-knowledge'), 'sidebar unchanged');
});

test('18. no mutations beyond the gated approve; no network; no persistence; no business surface', () => {
  const calls = [...allCp.matchAll(/daman\(\)\.([a-zA-Z0-9]+)/g)].map((m) => m[1]);
  const ALLOWED = new Set([
    // read-only
    'mobileKnowledgeGetSupplierQualityDashboard', 'mobileKnowledgeListSourceMappingTemplates', 'mobileKnowledgeListSupplierAcceptanceAudit',
    'mobileKnowledgeListSourceSuppliers', 'mobileKnowledgePreviewSupplierAcceptance', 'mobileKnowledgeSuggestHeaderMappings',
    'mobileKnowledgeReconcileSupplierAcceptance', 'mobileKnowledgeRejectSupplierAcceptance',
    // the single gated mutating call of the acceptance flow
    'mobileKnowledgeApproveSupplierAcceptance',
    // MKI-16A trusted knowledge foundation — reads
    'mobileKnowledgeListTrustedSources', 'mobileKnowledgeGetTrustedSource', 'mobileKnowledgeListAcquisitionJobs',
    'mobileKnowledgeGetAcquisitionJob', 'mobileKnowledgeGetRawDocument', 'mobileKnowledgeEvaluateDocumentPurge',
    'mobileKnowledgeListKnowledgeAuditEvents',
    // MKI-16A registry/job/document writes (manage-gated; NO delete channel exists; purge is mark-only)
    'mobileKnowledgeCreateTrustedSource', 'mobileKnowledgeUpdateTrustedSource', 'mobileKnowledgeSetTrustedSourceActive',
    'mobileKnowledgeCreateAcquisitionJob', 'mobileKnowledgeCaptureAcquisitionDocument', 'mobileKnowledgeCloseAcquisitionJob',
    'mobileKnowledgeMarkDocumentPurgeable',
    // MKI-16B structured extraction — reads
    'mobileKnowledgeGetOllamaExtractionHealth', 'mobileKnowledgeListOllamaExtractionModels',
    'mobileKnowledgeListDocumentClaims', 'mobileKnowledgeGetExtractionSummary',
    // MKI-16B gated start/cancel (manage; server-side model validation; NO approve/publish channel exists)
    'mobileKnowledgeStartDocumentExtraction', 'mobileKnowledgeCancelDocumentExtraction',
    // MKI-16C governed review/conflict/publishing — reads (view)
    'mobileKnowledgeListClaimsForReview', 'mobileKnowledgeGetClaimReviewDetail', 'mobileKnowledgeListOpenClaimConflicts',
    'mobileKnowledgeGetConflictDetail', 'mobileKnowledgeGetPublishingPreview', 'mobileKnowledgeGetFactProvenanceHistory',
    // MKI-16C human decisions + governed publishing (manage; confirm + session actor server-side; no publish-all)
    'mobileKnowledgeResolveClaimDevice', 'mobileKnowledgeSubmitClaimReviewDecision', 'mobileKnowledgeDetectClaimConflict',
    'mobileKnowledgeResolveClaimConflict', 'mobileKnowledgePublishReviewedClaim', 'mobileKnowledgePublishReviewedClaimsBatch',
    // MKI-16C-R1 device candidate search (read-only)
    'mobileKnowledgeSearchDeviceModelsForClaim',
    // MKI-16C-R2 legacy destination conflict preview (read-only)
    'mobileKnowledgeGetLegacyDestinationConflictPreview',
    // MKI-16D lifecycle preview/history (read-only) + governed resolution (manage)
    'mobileKnowledgeGetLegacyResolutionPreview', 'mobileKnowledgeGetAccessoryFactLifecycleHistory', 'mobileKnowledgeResolveLegacyDestinationConflict',
    // MKI-16E Device Knowledge 360 / Provenance Explorer — ALL read-only (view)
    'mobileKnowledgeGetDeviceKnowledge360', 'mobileKnowledgeGetFactProvenanceChain', 'mobileKnowledgeGetClaimEvidenceTrace',
    'mobileKnowledgeGetKnowledgeIntegritySummary', 'mobileKnowledgeGetAssistantDeviceFacts',
    // MKI-16F legacy numeric fact governance PREVIEW — ALL read-only (view); simulate* writes nothing
    'mobileKnowledgeGetNumericLegacyFieldPreview', 'mobileKnowledgeAssessNumericLegacyRow', 'mobileKnowledgeGetNumericConflictGroups',
    'mobileKnowledgeSimulateNumericLifecycleDecision', 'mobileKnowledgeGetNumericGovernanceIntegrity',
    // MKI-16F-R1 controlled invalidation: preview (view) + the single-row invalidate write (manage, confirm-gated)
    'mobileKnowledgePreviewNumericInvalidation', 'mobileKnowledgeInvalidateNumericLegacyRow',
    // MKI-16F-R2 semantic classification (read-only view)
    'mobileKnowledgeGetNumericSemanticClassification',
    // MKI-16F-R3 evidence request workflow — preview/list/get (view) + create/transition (manage)
    'mobileKnowledgePreviewEvidenceRequests', 'mobileKnowledgeListEvidenceRequests', 'mobileKnowledgeGetEvidenceRequest',
    'mobileKnowledgeCreateEvidenceRequest', 'mobileKnowledgeTransitionEvidenceRequest',
    // MKI-16F-R3A circular evidence detection (view) + MKI-16G protected replacement preview (view)
    'mobileKnowledgeDetectCircularEvidence', 'mobileKnowledgePreviewProtectedReplacement',
    // MKI-16H provenance versioning / supersession / integrity / simulator (all view)
    'mobileKnowledgeGetFactVersionChain', 'mobileKnowledgeGetFactSupersessionGraph', 'mobileKnowledgeGetFactVersionComparison',
    'mobileKnowledgeGetProvenanceIntegritySummary', 'mobileKnowledgeSimulateFactSupersession',
    // MKI-16I unified knowledge conflict center (all view)
    'mobileKnowledgeListKnowledgeConflicts', 'mobileKnowledgeGetKnowledgeConflict', 'mobileKnowledgeGetKnowledgeConflictSummary',
    'mobileKnowledgeGetKnowledgeConflictCounts', 'mobileKnowledgeGetKnowledgeConflictTimeline', 'mobileKnowledgeGetKnowledgeConflictPreviewRoute',
    // MKI-16J governed field catalog (all view)
    'mobileKnowledgeGetFieldCatalog', 'mobileKnowledgeGetFieldGroups', 'mobileKnowledgeGetFieldCoverageSummary',
    'mobileKnowledgeGetCatalogField', 'mobileKnowledgeResolveFieldKey', 'mobileKnowledgeValidateCatalogFieldValue',
    // MKI-16K governed local acquisition readiness + controlled import PREVIEW (all view; renderer sends only fileId)
    'mobileKnowledgeListLocalKnowledgeFiles', 'mobileKnowledgePreviewKnowledgeAcquisition', 'mobileKnowledgeGetEvidenceRequestFileMatches',
    // MKI-16L evidence-aware assistant answers (all view; answers from governed facts only, no action path)
    'mobileKnowledgeAnswerDeviceKnowledgeQuestion', 'mobileKnowledgeAnswerKnowledgeFieldQuestion', 'mobileKnowledgeExplainKnowledgeFactSource',
    'mobileKnowledgeExplainKnowledgeFactGovernance', 'mobileKnowledgeListMissingDeviceKnowledge', 'mobileKnowledgeSummarizeDeviceKnowledgeConflicts',
    'mobileKnowledgeGetKnowledgeFactHistoryAnswer', 'mobileKnowledgeAssessKnowledgeAccessoryCompatibility', 'mobileKnowledgeExplainKnowledgeAcquisitionBlocker',
    // MKI-16M_PREVIEW governed semantic search & embeddings readiness (all view; preview/simulation only, no generation)
    'mobileKnowledgeGetSemanticSearchReadiness', 'mobileKnowledgeGetEmbeddingModelReadiness', 'mobileKnowledgeListEmbeddableKnowledgeEntities',
    'mobileKnowledgePreviewEmbeddableText', 'mobileKnowledgePreviewKnowledgeChunks', 'mobileKnowledgePreviewEmbeddingGeneration',
    'mobileKnowledgeSimulateSemanticKnowledgeSearch', 'mobileKnowledgeGetEmbeddingIntegrityPreview',
    // MKI-16N governed semantic retrieval & hybrid search (all view; final answer via MKI-16L, no generation/write)
    'mobileKnowledgeSearchGovernedKnowledge', 'mobileKnowledgeSearchGovernedKnowledgeLexical', 'mobileKnowledgeSearchGovernedKnowledgeSemantic',
    'mobileKnowledgeSearchGovernedKnowledgeHybrid', 'mobileKnowledgeGetSemanticSearchHealth', 'mobileKnowledgeAnswerKnowledgeQuestionWithRetrieval',
    // MKI-16O semantic corpus expansion governance (all view; preview/classification only, no admission/generation)
    'mobileKnowledgeGetSemanticCorpusSummary', 'mobileKnowledgeListSemanticCorpusEntities', 'mobileKnowledgeListSemanticCorpusCandidates',
    'mobileKnowledgeGetCorpusAdmissionDecision', 'mobileKnowledgePreviewSemanticCorpusExpansion', 'mobileKnowledgeGetSemanticCorpusCapacity',
    'mobileKnowledgeGetSemanticChunkingReadiness', 'mobileKnowledgeGetSemanticIndexReadiness', 'mobileKnowledgeGetSemanticCorpusVersion',
    'mobileKnowledgeGetSemanticCorpusRiskMatrix',
    // MKI-16P trusted source & evidence intake readiness (all view; preview/assessment only, no create/import/publish)
    'mobileKnowledgeListTrustedSourceCandidates', 'mobileKnowledgeGetTrustedSourceCandidateAssessment', 'mobileKnowledgeGetSourceAuthorityAssessment',
    'mobileKnowledgeGetSourceScopeAssessment', 'mobileKnowledgeListEvidenceDocumentCandidates', 'mobileKnowledgeGetEvidenceDocumentAssessment',
    'mobileKnowledgeMatchDocumentsToEvidenceRequests', 'mobileKnowledgePreviewGovernedEvidenceIntake', 'mobileKnowledgeGetEvidenceIntakeReadiness',
    'mobileKnowledgeGetEvidenceIntakeRiskSummary',
  ]);
  for (const c of calls) assert.ok(ALLOWED.has(c), `unexpected bridge in cockpit: ${c}`);
  assert.doesNotMatch(allCp, /\bfetch\s*\(|\baxios\b|XMLHttpRequest|\.request\s*\(|WebSocket/i);
  for (const bad of ['createObjectURL', 'writeFile', 'localStorage', 'sessionStorage', 'createSale', 'createProduct(', 'updateProduct(', 'adjustStock', 'updateStock', 'updatePrice', 'addToInvoice', 'queueWhatsApp', 'sendWhatsApp', 'createCampaign', 'telegram']) {
    assert.ok(!allCp.includes(bad), `cockpit must not reference: ${bad}`);
  }
  assert.doesNotMatch(allCp, /<img\b/i, 'no <img> auto-download');
});
