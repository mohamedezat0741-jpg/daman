import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 115G guard: the Copilot import-draft refinement is preview-only. The summary/rows/issues
// components are pure presentational; the hook stays preview-only (no approval, no execution). No
// executor, no product/media mutation. Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-import-draft guard');
}
const ROOT = repoRoot();
const BASE = 'app/ui/modules/copilot';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

const summary = read(`${BASE}/CopilotImportDraftSummary.tsx`);
const rowsView = read(`${BASE}/CopilotImportRowsPreview.tsx`);
const issues = read(`${BASE}/CopilotImportIssuesPanel.tsx`);
const preview = read(`${BASE}/CopilotImportPreview.tsx`);
const hook = read(`${BASE}/useCopilotImportPreview.ts`);
const allCode = [summary, rowsView, issues, preview, hook].map(stripTsComments).join('\n');

test('summary / rows / issues components exist', () => {
  assert.match(summary, /export function CopilotImportDraftSummary\(/);
  assert.match(rowsView, /export function CopilotImportRowsPreview\(/);
  assert.match(issues, /export function CopilotImportIssuesPanel\(/);
});

test('required preview-only texts present', () => {
  const joined = `${summary}\n${rowsView}\n${issues}\n${preview}`;
  for (const s of ['مسودة معاينة فقط', 'لا يتم إنشاء منتجات', 'لا يتم تعديل بيانات', 'تم منع التنفيذ']) {
    assert.ok(joined.includes(s), `required text missing: ${s}`);
  }
  assert.ok(rowsView.includes('لا توجد صفوف للعرض'), 'empty rows text missing');
});

test('hook keeps the preview-only draft flags', () => {
  assert.match(hook, /isPreviewOnly\s*=\s*true/);
  assert.match(hook, /canRequestApproval\s*=\s*false/);
});

test('NO dialog executor / files executor / product mutation / media attach', () => {
  assert.doesNotMatch(allCode, /importProductsFromDialog|importProductsFromFiles|analyzeProductsImportFromFiles/i, 'no dialog/files executor / service analyze');
  assert.doesNotMatch(allCode, /addProductMedia|createProduct|updateProduct/i, 'no product/media mutation');
  // only the session bridges are allowed (preview/execute)
  const noSafe = allCode
    .replace(/window\.daman\.analyzeProductsImportSessionFromDialog/g, '')
    .replace(/window\.daman\.importProductsFromSession/g, '');
  assert.doesNotMatch(noSafe, /window\.daman/, 'only the session bridges are allowed');
});

test('the draft sub-components (summary/rows/issues) have no execute/apply control', () => {
  for (const src of [summary, rowsView, issues]) {
    assert.doesNotMatch(src, /executeImport|importNow|applyImport|تنفيذ الاستيراد|approveExecution/i, 'draft sub-components must not execute');
  }
});

test('no sale / queue / followup / financial mutation / file APIs / timers', () => {
  assert.doesNotMatch(allCode, /sales:create|createSale|checkout/i);
  assert.doesNotMatch(allCode, /queueMessage|processQueue|sendQueueItemNow|sendMessage|sendMessageWithAttachment/i);
  assert.doesNotMatch(allCode, /followup:create|createFollowupTask/i);
  assert.doesNotMatch(allCode, /INSERT INTO|UPDATE\s+\w+\s+SET|DELETE FROM|adjustLoyalty|addCustomerPayment|cashboxService/i);
  assert.doesNotMatch(allCode, /type=["']file["']|onDrop|FileReader|FormData|new Blob\(|createObjectURL/i);
  for (const api of ['setInterval', 'requestAnimationFrame']) assert.equal(allCode.includes(api), false, `forbidden timer: ${api}`);
});

test('summary / rows / issues stay pure presentational (no backend/bridge import)', () => {
  for (const src of [summary, rowsView, issues]) {
    assert.doesNotMatch(src, /window\.daman|ipcRenderer|from '[^']*app\/server|from '[^']*app\/electron|@shared\//);
  }
});
