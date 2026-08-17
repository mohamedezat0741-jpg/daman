import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16C UI guard: the claim-governance workspace (review + conflicts + publishing). Click-gated bridges only,
// NO publish button inside the Claim Review Drawer, a SEPARATE publishing-preview stage guarded by a confirm
// checkbox + balanced reconciliation, Arabic/RTL, and a hard absence of any product/stock/price/POS surface or
// renderer-chosen table/column/writer/SQL.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const gov = read('app/ui/modules/mobile-knowledge/cockpit/ClaimGovernanceWorkspace.tsx');
const shell = read('app/ui/modules/mobile-knowledge/cockpit/MobileKnowledgeCockpitShell.tsx');
const review = read('app/ui/modules/mobile-knowledge/cockpit/ExtractionReviewWorkspace.tsx');
function everyIndexOf(s: string, needle: string): number[] { const out: number[] = []; let i = s.indexOf(needle); while (i >= 0) { out.push(i); i = s.indexOf(needle, i + 1); } return out; }

test('A. bridges: only the eleven MKI-16C channels, each inside a mutationFn, no effects', () => {
  const ALLOWED = new Set([
    'mobileKnowledgeListClaimsForReview', 'mobileKnowledgeGetClaimReviewDetail', 'mobileKnowledgeListOpenClaimConflicts',
    'mobileKnowledgeGetConflictDetail', 'mobileKnowledgeGetPublishingPreview', 'mobileKnowledgeGetFactProvenanceHistory',
    'mobileKnowledgeResolveClaimDevice', 'mobileKnowledgeSubmitClaimReviewDecision', 'mobileKnowledgeDetectClaimConflict',
    'mobileKnowledgeResolveClaimConflict', 'mobileKnowledgePublishReviewedClaim', 'mobileKnowledgePublishReviewedClaimsBatch',
    'mobileKnowledgeSearchDeviceModelsForClaim',   // MKI-16C-R1 device candidate search (read-only)
    'mobileKnowledgeGetLegacyDestinationConflictPreview',   // MKI-16C-R2 legacy inspection (read-only)
    'mobileKnowledgeGetLegacyResolutionPreview', 'mobileKnowledgeGetAccessoryFactLifecycleHistory',   // MKI-16D read
    'mobileKnowledgeResolveLegacyDestinationConflict',   // MKI-16D governed resolution (manage)
  ]);
  for (const c of gov.match(/daman\(\)\.([a-zA-Z]+)/g) ?? []) assert.ok(ALLOWED.has(c.replace('daman().', '')), `unexpected bridge: ${c}`);
  for (const idx of everyIndexOf(gov, 'daman().')) {
    const before = gov.lastIndexOf('mutationFn', idx);
    const eff = gov.lastIndexOf('useEffect(', idx);
    assert.ok(before >= 0 && before > eff, 'every bridge call is inside a mutationFn');
  }
  assert.ok(!gov.includes('useEffect('), 'zero effects — nothing auto-runs');
});

test('B. the Claim Review Drawer has NO publish button; publishing is a separate stage', () => {
  const drawer = gov.slice(gov.indexOf('function ClaimReviewDrawer'), gov.indexOf('interface ClaimReviewDetailShape'));
  assert.ok(!/mobileKnowledgePublishReviewedClaim/.test(drawer), 'no publish bridge in the review drawer');
  assert.ok(!/نشر الحقائق|publishReviewedClaim/.test(drawer), 'no publish action in the review drawer');
  assert.ok(drawer.includes('قبول للنشر') && drawer.includes('تعديل ثم قبول') && drawer.includes('رفض') && drawer.includes('تأجيل'), 'the four review decisions present');
  assert.ok(gov.includes('data-section="review-decisions"'), 'review decisions block present');
});

test('C. publishing preview is gated: confirm checkbox + reconciliation holds + no open conflict', () => {
  assert.ok(gov.includes('data-section="publishing-preview"') && gov.includes('data-section="reconciliation"'), 'preview + reconciliation sections');
  assert.ok(gov.includes('data-section="publish-confirm"'), 'confirm checkbox present');
  assert.ok(gov.includes('reconciliation.holds'), 'holds consulted');
  assert.ok(gov.includes("i.reason === 'conflict_open'") || gov.includes('conflict_open'), 'open-conflict items block publish');
  // the publish button is disabled unless canPublish (confirm + holds + no conflict)
  assert.ok(gov.includes('disabled={!canPublish'), 'publish disabled without the full gate');
  assert.ok(gov.includes('نشر الحقائق المعتمدة'), 'the governed publish label');
});

test('D. conflict center: the four resolutions; suggestion is labelled as suggestion only', () => {
  assert.ok(gov.includes('اختيار هذا الادعاء') && gov.includes('الاحتفاظ بالحقيقة الحالية') && gov.includes('رفض الجميع') && gov.includes('تأجيل'), 'four conflict decisions');
  assert.ok(gov.includes('data-section="conflict-decisions"'), 'conflict decisions block');
  assert.ok(gov.includes('مرشّح (اقتراح)') || gov.includes('اقتراح'), 'suggestion labelled as suggestion');
});

test('E. three governance tabs; entry wired inside the processing mode switch', () => {
  for (const t of ['مراجعة الادعاءات', 'مركز التعارضات', 'معاينة النشر']) assert.ok(gov.includes(t), `tab present: ${t}`);
  assert.ok(gov.includes('data-section="governance-tab-switch"'), 'tab switch present');
  assert.ok(shell.includes('<ClaimGovernanceWorkspace') && shell.includes('حوكمة الادعاءات'), 'governance mounted from the shell');
  assert.ok(shell.includes('data-section="processing-mode-switch"'), 'inside the processing mode switch');
});

test('F. no renderer-chosen table/column/writer/SQL; no actor sent from the renderer', () => {
  // code-shaped identifiers only (the header comment may describe what is FORBIDDEN in prose)
  assert.doesNotMatch(gov, /tableName|columnName|targetTable|writerId|publisherId|\.exec\(|\bINSERT\b|\bUPDATE\b|\bDELETE\b/, 'no table/column/writer/SQL concept in code');
  assert.doesNotMatch(gov, /actorId\s*:/, 'renderer never sends actorId');
  // confirm:true is sent explicitly; the server re-checks it
  assert.ok(gov.includes('confirm: true'), 'confirm sent explicitly on mutations');
});

test('G. no network / persistence / product-stock-price surface from the renderer', () => {
  assert.doesNotMatch(gov, /\bfetch\s*\(|axios|XMLHttpRequest|WebSocket/i, 'no renderer network');
  for (const bad of ['localStorage', 'sessionStorage', 'createObjectURL', 'writeFile']) assert.ok(!gov.includes(bad), `no persistence: ${bad}`);
  assert.doesNotMatch(gov, /product|stock|price|inventory|cashbox|invoice|السعر|المخزون|المنتج/i, 'no business surface');
  assert.doesNotMatch(gov, /<img\b/i);
});

test('I. MKI-16C-R1 device picker: suggestions labelled, explicit select + create paths, confirm checkboxes, no auto', () => {
  const panel = gov.slice(gov.indexOf('function DeviceResolvePanel'), gov.indexOf('// ---- Conflict Resolution Drawer'));
  assert.ok(panel.includes('data-section="device-resolve-panel"'), 'panel present');
  // suggestion is explicitly non-binding
  assert.ok(panel.includes('هذه اقتراحات فقط ولن يتم الربط دون اختيارك'), 'suggestion labelled as suggestion-only');
  assert.ok(panel.includes('data-section="device-suggestion"'), 'suggestion section');
  // existing-selection path with an explicit confirm checkbox + radio (no auto-selection / no default pick)
  assert.ok(panel.includes('data-section="device-candidates"') && panel.includes('type="radio"'), 'candidate list with explicit radio pick');
  assert.ok(panel.includes('data-section="confirm-select-device"') && panel.includes("mode: 'select_existing'"), 'confirm + select_existing');
  // separate create-new path with its own confirm checkbox
  assert.ok(panel.includes('data-section="device-create-new"') && panel.includes('data-section="confirm-create-device"'), 'separate create path + confirm');
  assert.ok(panel.includes("mode: 'confirm_identity'") && panel.includes('allowCreate: true'), 'create uses confirm_identity + allowCreate');
  // no hidden default, no auto-submit, no useEffect-driven search/link
  assert.ok(!/useEffect/.test(panel), 'no useEffect in the device panel');
  assert.ok(!/publishReviewedClaim|نشر الحقائق/.test(panel), 'no publish action in the device panel');
  // the picker is reached from the drawer via an explicit button (never auto-open)
  assert.ok(gov.includes('اختيار وربط الجهاز'), 'explicit device-picker button label');
});

test('J. MKI-16C-R2 legacy destination panel: shows conflict, read-only inspection, NO force/ignore/delete surface', () => {
  assert.ok(gov.includes('تعارض مع بيانات قديمة في الوجهة'), 'legacy conflict Arabic label');
  assert.ok(gov.includes('data-section="legacy-destination-panel"'), 'legacy panel present');
  assert.ok(gov.includes('فحص البيانات القديمة') && gov.includes('mobileKnowledgeGetLegacyDestinationConflictPreview'), 'read-only inspect button + bridge');
  // the panel shows governed vs legacy rows and the conflict counts
  assert.ok(gov.includes('legacy.destination.rows') && gov.includes('مكافئ') && gov.includes('متعارض'), 'rows + equivalent/conflicting shown');
  // NEVER a force-publish / ignore / delete ACTION affordance (a GhostButton/PrimaryButton label) — explanatory
  // prose like "لا نشر رغمًا" is fine; a clickable label is not.
  const labels = (gov.match(/label="[^"]*"/g) ?? []).join('\n');
  for (const bad of ['نشر رغمًا', 'تجاهل القديم', 'حذف الصف', 'force', 'ignore_legacy', 'deleteRow']) assert.ok(!labels.includes(bad), `forbidden legacy action label: ${bad}`);
  assert.ok(!/mobileKnowledgeResolveLegacyDestinationConflict/.test(gov) || gov.includes('confirm: true'), 'any legacy resolution call carries confirm');
  // publishing stays disabled: a blocked legacy item cannot flip canPublish
  assert.ok(gov.includes("i.reason === 'conflict_open'") || gov.includes('canPublish'), 'publish gate intact');
});

test('K. MKI-16D resolution center: active/historical rows, closed actions, confirm + fingerprint, NO destructive surface', () => {
  const rc = gov.slice(gov.indexOf('function LegacyResolutionCenter'), gov.indexOf('// ---- Conflict Resolution Drawer'));
  assert.ok(gov.includes('data-section="legacy-resolution-center"'), 'resolution center present');
  assert.ok(rc.includes('data-section="active-rows"') && rc.includes('data-section="historical-rows"'), 'shows active + historical rows');
  assert.ok(rc.includes('data-section="resolution-actions"') && rc.includes('data-section="confirm-legacy-resolution"'), 'actions + confirm checkbox');
  // the five closed actions are surfaced (Arabic labels; the ACTION_AR map lives at module scope)
  for (const a of ['اعتماد صف قديم مكافئ', 'اختيار قيمة الادعاء وتقاعد المتعارض', 'الاحتفاظ بالقيمة القديمة', 'تعليم صف غير صالح', 'تأجيل']) assert.ok(gov.includes(a), `action label: ${a}`);
  // execution sends the fingerprint + confirm, and the actor is NEVER sent from the renderer
  assert.ok(rc.includes('destinationFingerprint: pv?.destinationFingerprint') && rc.includes('confirm: true'), 'fingerprint + confirm sent');
  assert.doesNotMatch(rc, /actorId\s*:/, 'renderer never sends actorId');
  // NO destructive / force affordance as a clickable label
  const labels = (rc.match(/label=[`"][^`"]*[`"]/g) ?? []).join('\n');
  for (const bad of ['حذف', 'force', 'تقاعد شامل', 'retire all', 'تجاهل', 'نشر رغمًا']) assert.ok(!labels.includes(bad), `forbidden action label: ${bad}`);
  // protected-source + retirable badges are shown (source policy surfaced, not free text)
  assert.ok(rc.includes('مصدر محمي') && rc.includes('قابل للتقاعد'), 'source-policy badges');
  // MKI-16D-R1 decoupling: after a resolution the UI shows "not published yet" and NEVER auto-publishes
  assert.ok(rc.includes('لم يتم نشر الحقيقة بعد'), 'decoupling message: fact not published yet');
  assert.ok(rc.includes('data-section="legacy-resolution-result"'), 'separate result panel');
  assert.ok(!/publishReviewedClaim|adopt.*mutate\(\)|setStep\(/.test(rc), 'resolution NEVER auto-triggers publish/adopt/navigation');
  // MKI-16D-R2: adoption requires an EXPLICIT single-row radio (no default select), a confirmation note, and the
  // run button stays disabled until exactly one equivalent row is chosen.
  assert.ok(rc.includes("type=\"radio\" name=\"adoptrow\"") || rc.includes("type='radio'"), 'single-row radio for adoption');
  assert.ok(rc.includes('needsEquivalentRow') && rc.includes('selected.size === 1'), 'exactly one equivalent row required');
  assert.ok(rc.includes('data-section="adoption-selected-note"') && rc.includes('سيتم ربط الدليل بهذا الصف القديم تحديدًا'), 'explicit selection note (no new row)');
  assert.ok(rc.includes('أؤكد اعتماد الصف المحدد وربطه بالدليل'), 'explicit adoption confirmation label');
  assert.ok(!/checked=\{true\}|defaultChecked/.test(rc), 'no default-selected row');
});

test('H. the 16B extraction-review workspace still carries NO approve/publish surface (unchanged wall)', () => {
  assert.ok(!/approveMutation|publishMutation|publishReviewedClaim|submitClaimReviewDecision/.test(review), 'extraction review has no governance mutation');
  for (const btn of review.match(/<button[\s\S]*?<\/button>/g) ?? []) {
    assert.ok(!/(^|[^ل])اعتماد|نشر الحقائق|approve|publish/i.test(btn), `no approve/publish button in extraction review: ${btn.slice(0, 50)}`);
  }
});
