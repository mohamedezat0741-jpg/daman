import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 115I-2 guard: the Copilot import EXECUTION is approval-gated and session-only. The hook calls ONLY
// the session bridges (analyze + import-from-session); the panel requires an explicit approval checkbox;
// nothing auto-executes; no dialog executor / files executor / media attach / product mutation. Checks
// source content only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-import-execution guard');
}
const ROOT = repoRoot();
const BASE = 'app/ui/modules/copilot';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

const panel = read(`${BASE}/CopilotImportExecutionPanel.tsx`);
const hook = read(`${BASE}/useCopilotImportPreview.ts`);
const preview = read(`${BASE}/CopilotImportPreview.tsx`);
const hookCode = stripTsComments(hook);
const panelCode = stripTsComments(panel);
const all = `${hookCode}\n${panelCode}\n${stripTsComments(preview)}`;

test('execution panel exists and the hook wires the session bridges', () => {
  assert.match(panel, /export function CopilotImportExecutionPanel\(/);
  assert.match(hookCode, /window\.daman\.analyzeProductsImportSessionFromDialog\(\)/, 'preview must use the session analyze bridge');
  assert.match(hookCode, /window\.daman\.importProductsFromSession\(/, 'execution must use importProductsFromSession');
});

test('NO dialog executor / files executor / media attach / product mutation in any copilot import file', () => {
  assert.doesNotMatch(all, /importProductsFromDialog|importProductsFromFiles|analyzeProductsImportFromFiles/i, 'no dialog/files executor');
  assert.doesNotMatch(all, /addProductMedia|createProduct|updateProduct/i, 'no media attach / product mutation');
  // only the two session bridges may appear as window.daman calls
  const noSafe = all
    .replace(/window\.daman\.analyzeProductsImportSessionFromDialog/g, '')
    .replace(/window\.daman\.importProductsFromSession/g, '');
  assert.doesNotMatch(noSafe, /window\.daman/, 'only the session bridges are allowed');
});

test('execution is approval-gated: checkbox + all safety + blocked texts present', () => {
  assert.ok(panel.includes('أوافق على تنفيذ الاستيراد بناءً على هذه المعاينة'), 'approval checkbox text missing');
  assert.ok(panel.includes('تنفيذ الاستيراد الآن'), 'execute button text missing');
  assert.ok(panel.includes('لا يمكن تنفيذ الاستيراد'), 'blocked text missing');
  for (const s of ['التنفيذ يتم عبر خدمات DAMAN', 'لا يوجد تعديل مباشر في قاعدة البيانات', 'لا يتم ربط الصور في هذه المرحلة', 'لن يتم فتح اختيار ملف جديد عند التنفيذ']) {
    assert.ok(panel.includes(s), `safety text missing: ${s}`);
  }
  assert.match(panel, /type="checkbox"/);
});

test('button enablement requires approval; nothing auto-executes', () => {
  // the execute button is disabled unless approved (and not importing/success)
  assert.match(panel, /const canExecute = approved && !importing && !success/);
  assert.match(panel, /onClick=\{onExecute\} disabled=\{!canExecute\}/);
  // no useEffect auto-calls execution
  assert.doesNotMatch(panelCode, /useEffect/);
  assert.doesNotMatch(hookCode, /useEffect/);
});

test('hook gates execution by session + readyToImport before calling the bridge', () => {
  const exec = hookCode.slice(hookCode.indexOf('const executeImport'));
  assert.match(exec, /if \(!sessionId\)/, 'must block when no session');
  assert.match(exec, /readyToImport !== true/, 'must block when not ready');
  const guardIdx = exec.indexOf('readyToImport !== true');
  const callIdx = exec.indexOf('window.daman.importProductsFromSession');
  assert.ok(guardIdx !== -1 && callIdx !== -1 && guardIdx < callIdx, 'guards must precede the bridge call');
});

test('no file APIs / backend imports / unrelated mutations / timers (type import allowed)', () => {
  assert.doesNotMatch(all, /type=["']file["']|onDrop|onDragOver|FileReader|FormData|new Blob\(|createObjectURL/i);
  assert.doesNotMatch(panelCode, /from '[^']*app\/server|from '[^']*app\/electron|@shared\//, 'panel must be pure presentational');
  assert.doesNotMatch(all, /sales:create|createSale|checkout|queueMessage|sendMessage|followup:create|createFollowupTask|adjustLoyalty|addCustomerPayment|cashboxService/i);
  for (const api of ['setInterval', 'requestAnimationFrame']) assert.equal(all.includes(api), false, `forbidden timer: ${api}`);
});
