import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase MKI-15X guard: the review experience inside the Focus Workspace is EXCEPTION-FIRST — issue categories with
// counts come before healthy rows, a category opens only its items, healthy rows stay collapsed, full details open
// in a drawer, and the approval surface is the standalone bottom bar (never inside a table).

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const ROOT = repoRoot();
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');
const processing = read('app/ui/modules/mobile-knowledge/cockpit/SupplierProcessingWorkspace.tsx');
const issues = read('app/ui/modules/mobile-knowledge/cockpit/SupplierIssuesPanel.tsx');
const bar = read('app/ui/modules/mobile-knowledge/cockpit/SupplierApprovalBar.tsx');
const flow = read('app/ui/modules/mobile-knowledge/workspace/acceptance-flow.ts');

test('A. sticky file context header shows file / supplier / template / status / expiry', () => {
  assert.ok(processing.includes('data-section="processing-context-header"') && processing.includes('sticky'), 'sticky context header');
  for (const s of ['الملف قيد المعالجة', 'المورد', 'القالب', 'انتهاء المعاينة']) assert.ok(processing.includes(s), `header field: ${s}`);
});

test('B. exception-first buckets are pure and complete (seven categories, most specific first)', () => {
  for (const k of ['rejected', 'duplicate', 'unknown_model', 'unknown_brand', 'missing_field', 'review_required', 'existing_db']) assert.ok(issues.includes(`'${k}'`), `bucket: ${k}`);
  assert.ok(issues.includes('export function bucketIssues'), 'pure bucketing helper');
  assert.ok(issues.includes('healthy: ReviewRow[]'), 'healthy rows separated from issues');
  assert.ok(!issues.includes('daman('), 'issues panel calls no bridge');
});

test('C. opening a category shows ONLY its rows; healthy rows never render in the issues step', () => {
  assert.ok(issues.includes('const rows = activeCategory ? buckets.get(activeCategory)! : []'), 'items come only from the selected bucket');
  assert.ok(issues.includes('الصفوف السليمة لا تُعرض هنا'), 'healthy rows excluded wording');
});

test('D. healthy rows are collapsed by default in the rows step and open in a drawer for details', () => {
  assert.match(processing, /\[healthyOpen, setHealthyOpen\] = useState\(false\)/, 'collapsed by default');
  assert.ok(processing.includes('عرض الصفوف السليمة'), 'explicit toggle to reveal healthy rows');
  assert.ok(processing.includes('<DetailsDrawer') && processing.includes('setDrawerRow('), 'row details in a drawer');
  for (const s of ['البيانات الأصلية من الملف', 'الحقائق المُوحَّدة الناتجة', 'التشخيص']) assert.ok(processing.includes(s), `drawer section: ${s}`);
});

test('E. the always-visible issues side panel routes to the issues step by category', () => {
  assert.ok(issues.includes('IssuesSideSummary'), 'side summary exists');
  assert.ok(processing.includes('<IssuesSideSummary') && processing.includes('openIssues'), 'processing hosts it and routes clicks to step 5');
});

test('F. approval is ONLY in the standalone bar with all gates; nothing approves from the canvas', () => {
  assert.ok(processing.includes('<SupplierApprovalBar'), 'bar hosted by the workspace');
  assert.ok(!processing.includes('ApproveSupplierAcceptance'), 'canvas never calls approve');
  assert.ok(bar.includes('!reconciliationHolds') && bar.includes('!confirmChecked') && bar.includes('Date.parse(preview.expiresAt)'), 'gates in the bar');
  assert.doesNotMatch(processing + issues + bar + flow, /bypass|force[_ ]?approve|skipReconciliation|overrideGate/i, 'no escape hatch');
});

test('G. empty states guide the user; no giant always-open table', () => {
  assert.ok(processing.includes('لا معاينة بعد') || processing.includes('شغّل المعاينة أولًا'), 'empty state present');
  assert.ok(processing.includes('max-h-[420px]'), 'healthy rows list is bounded when opened');
});
