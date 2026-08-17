import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// MKI-16F UI guard: the legacy numeric governance panel is READ-ONLY preview + SIMULATION. It bridges ONLY the five
// view-only MKI-16F channels, each inside a mutationFn (click-gated, no auto-run effects). It exposes NO live
// execution: no publish / retire / invalidate / adopt / auto-fix bridge, and no lifecycle-write. Decision buttons
// only call the SIMULATE channel (previewOnly). Arabic/RTL, data-section markers present, no product/POS surface.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
function stripComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const PANEL = 'app/ui/modules/mobile-knowledge/cockpit/NumericLegacyGovernancePanel.tsx';
const panel = read(PANEL);
const panelCode = stripComments(panel);   // vocab checks run on code only (a comment may mention what it does NOT do)
const parent = read('app/ui/modules/mobile-knowledge/cockpit/DeviceKnowledge360Panel.tsx');

test('A. bridges: ONLY the MKI-16F read/simulate channels + the MKI-16F-R1 preview/invalidate pair, each in a mutationFn', () => {
  const ALLOWED = new Set([
    // MKI-16F read-only assessment/simulation
    'mobileKnowledgeGetNumericLegacyFieldPreview', 'mobileKnowledgeAssessNumericLegacyRow', 'mobileKnowledgeGetNumericConflictGroups',
    'mobileKnowledgeSimulateNumericLifecycleDecision', 'mobileKnowledgeGetNumericGovernanceIntegrity',
    // MKI-16F-R1 controlled invalidation: preview (read-only) + invalidate (the sole write, confirm-gated below)
    'mobileKnowledgePreviewNumericInvalidation', 'mobileKnowledgeInvalidateNumericLegacyRow',
    // MKI-16F-R2 semantic classification (read-only)
    'mobileKnowledgeGetNumericSemanticClassification',
    // MKI-16F-R3 evidence request preview/list (read-only; live create/transition are NOT wired into this panel yet)
    'mobileKnowledgePreviewEvidenceRequests', 'mobileKnowledgeListEvidenceRequests',
  ]);
  const calls = panel.match(/daman\(\)\.([a-zA-Z0-9]+)/g) ?? [];
  assert.ok(calls.length > 0, 'panel must bridge at least one channel');
  for (const c of calls) assert.ok(ALLOWED.has(c.replace('daman().', '')), `unexpected bridge: ${c}`);
  assert.ok(!panel.includes('useEffect('), 'zero effects — every call is click-gated');
});

test('B. the ONLY write bridge is the single-row invalidation; no other mutation bridge exists', () => {
  for (const bad of [
    'mobileKnowledgeResolveLegacyDestinationConflict', 'mobileKnowledgePublishReviewedClaim', 'mobileKnowledgeSubmitClaimReviewDecision',
    'mobileKnowledgeResolveClaimConflict', 'mobileKnowledgeResolveClaimDevice', 'mobileKnowledgeStartDocumentExtraction',
    'mobileKnowledgeApproveSupplierAcceptance', 'mobileKnowledgeDelete', 'mobileKnowledgeRetire',
  ]) {
    assert.ok(!panel.includes(bad), `numeric panel must not call a foreign mutation bridge: ${bad}`);
  }
  // the write payload must never carry a raw-value change, an actor, or a forbidden auto-decision.
  // (rowIds is allowed — it belongs to the READ-ONLY simulate call, not the write.)
  for (const key of ['selectedRowIds', 'actorId', 'requirement_value:', 'numeric_value:', 'choose_highest', 'absolute_value_fix', 'force:']) {
    assert.ok(!panelCode.includes(key), `numeric panel must not assemble a forbidden write field: ${key}`);
  }
  // the WRITE bridge (invalidate) must bind a SINGLE selectedRowId, never a row list
  assert.match(panelCode, /mobileKnowledgeInvalidateNumericLegacyRow\([\s\S]{0,240}selectedRowId: invRow/, 'invalidate sends a single selectedRowId');
});

test('C. simulation stays preview-only; invalidation is CONFIRM-gated and single-row', () => {
  assert.ok(panel.includes('runSim') && panel.includes('mobileKnowledgeSimulateNumericLifecycleDecision'), 'simulation path present');
  assert.ok(panel.includes('محاكاة') && (panel.includes('بلا تنفيذ') || panel.includes('محاكاة فقط')), 'simulation labelled preview-only');
  // invalidation gating: a confirm checkbox with the exact wording, single radio selection, and a disabled guard
  assert.ok(panel.includes('type="radio"') && panel.includes('name="numeric-invalidation-row"'), 'single-select radio for the target row');
  assert.ok(panel.includes('أؤكد إبطال صف -20 المحدد فقط مع الاحتفاظ بالقيمة الأصلية'), 'exact confirm wording present');
  assert.ok(panel.includes('سيتم إبطال هذا الصف تاريخيًا دون حذف أو تعديل القيمة الخام'), 'historical-invalidation notice present');
  assert.ok(/disabled=\{!invConfirm/.test(panel), 'execute button is disabled until confirm is checked');
  assert.ok(panel.includes("classification !== 'invalid_negative'"), 'execute is disabled for any non invalid_negative row');
  // confirm sent to the write bridge is the literal true (server re-checks); no auto-second-action beyond a re-read
  assert.ok(panel.includes('confirm: true'), 'confirm:true is sent explicitly');
});

test('D. required sections present as data-section markers (incl. the invalidation section)', () => {
  for (const s of ['numeric-governance-root', 'numeric-governance-summary', 'numeric-governance-rows', 'numeric-governance-detail-drawer', 'numeric-governance-simulation', 'numeric-governance-integrity', 'numeric-governance-invalidation', 'numeric-governance-semantic', 'numeric-governance-evidence']) {
    assert.ok(panel.includes(`data-section="${s}"`), `missing section: ${s}`);
  }
});

test('D2. NO default row selection; invalidation state starts empty', () => {
  assert.ok(panel.includes('useState<string | null>(null)') || panel.includes('setInvRow(null)'), 'invRow has no default selection');
  assert.ok(/useState\(false\)/.test(panel), 'invConfirm defaults to false (unchecked)');
});

test('E. no auto-correction / winner vocabulary in the UI code; no product/POS surface', () => {
  for (const bad of ['choose_highest', 'choose_lowest', 'average', 'absolute_value_fix', 'Math.abs', 'Math.max', 'Math.min']) {
    assert.ok(!panelCode.includes(bad), `numeric panel code must not offer an auto-resolution: ${bad}`);
  }
  assert.doesNotMatch(panel, /\b(price|السعر|المخزون|inventory|cashbox|POS|بيع)\b/i, 'no price/stock/POS surface');
});

test('F. mounted read-only inside Device Knowledge 360 (parent renders it, adds no new bridge)', () => {
  assert.ok(parent.includes('NumericLegacyGovernancePanel'), 'the 360 panel mounts the numeric governance panel');
  assert.ok(parent.includes('data-section="device360-numeric-governance"'), 'mounted under its own read section');
  // the parent must NOT itself gain a numeric bridge — its bridges stay the 16E four/five
  assert.ok(!/daman\(\)\.mobileKnowledge(Get|Assess|Simulate)Numeric/.test(parent), 'parent must not call numeric bridges directly');
});

test('G. panel file exists', () => {
  assert.ok(existsSync(resolve(ROOT, PANEL)), 'NumericLegacyGovernancePanel must exist');
});
