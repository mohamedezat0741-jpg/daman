import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 116C guard: the Copilot image-attach UI is approval-gated and session-only. The hook calls ONLY the
// image-attach session bridges; the panel requires an approval checkbox; nothing auto-executes; no
// pickProductMedia / addProductMedia / paths / file APIs. Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-image-attach-ui guard');
}
const ROOT = repoRoot();
const BASE = 'app/ui/modules/copilot';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

const hook = read(`${BASE}/useCopilotImageAttachSession.ts`);
const panel = read(`${BASE}/CopilotImageAttachPanel.tsx`);
const table = read(`${BASE}/CopilotImageAttachMappingTable.tsx`);
const summary = read(`${BASE}/CopilotImageAttachSummary.tsx`);
const hookCode = stripTsComments(hook);
const panelCode = stripTsComments(panel);
const all = `${hookCode}\n${panelCode}\n${stripTsComments(table)}\n${stripTsComments(summary)}`;

test('hook + panel + table exist; hook wires only the image-attach session bridges', () => {
  assert.match(hook, /export function useCopilotImageAttachSession\(/);
  assert.match(panel, /export function CopilotImageAttachPanel\(/);
  assert.match(table, /export function CopilotImageAttachMappingTable\(/);
  assert.match(hookCode, /window\.daman\.analyzeProductImageAttachSessionFromDialog\(\)/);
  assert.match(hookCode, /window\.daman\.executeProductImageAttachSession\(/);
});

test('NO pickProductMedia / addProductMedia / assetPaths / file paths', () => {
  assert.doesNotMatch(all, /pickProductMedia|addProductMedia|assetPaths/i, 'no media pick/attach or assetPaths');
  assert.doesNotMatch(all, /filePath|absolutePath/i, 'no path exposure');
  // only the two image-attach session bridges may appear as window.daman calls
  const noSafe = all
    .replace(/window\.daman\.analyzeProductImageAttachSessionFromDialog/g, '')
    .replace(/window\.daman\.executeProductImageAttachSession/g, '');
  assert.doesNotMatch(noSafe, /window\.daman/, 'only the image-attach session bridges are allowed');
});

test('no file APIs / drag-drop / object url', () => {
  assert.doesNotMatch(all, /type=["']file["']|onDrop|onDragOver|FileReader|FormData|new Blob\(|createObjectURL/i);
});

test('approval-gated: checkbox + execute button + safety texts present', () => {
  assert.ok(panel.includes('أوافق على ربط الصور المحددة بالمنتجات المعروضة'), 'approval checkbox text missing');
  assert.ok(panel.includes('ربط الصور الآن'), 'execute button text missing');
  assert.ok(panel.includes('ربط صور المنتجات'), 'title missing');
  for (const s of ['لا يتم إرسال مسارات الملفات إلى الواجهة', 'لن يتم فتح اختيار صور جديد عند التنفيذ', 'لا يوجد تعديل مباشر في قاعدة البيانات من Copilot']) {
    assert.ok(panel.includes(s), `safety text missing: ${s}`);
  }
  assert.match(panel, /const canExecute = approved && approvedIds\.length > 0 && !attaching && !success/);
  assert.match(panel, /onClick=\{\(\) => executeImageAttach\(approvedIds\)\} disabled=\{!canExecute\}/);
});

test('no auto-execution (no useEffect) and execution is gated in the hook', () => {
  assert.doesNotMatch(panelCode, /useEffect/);
  assert.doesNotMatch(hookCode, /useEffect/);
  const exec = hookCode.slice(hookCode.indexOf('const executeImageAttach'));
  assert.match(exec, /if \(!sessionId\)/, 'block when no session');
  assert.match(exec, /approvedMappingIds\.length === 0/, 'block when no approved ids');
});

test('no backend/electron/shared imports in panel/table/summary; no unrelated mutations; no timers', () => {
  for (const src of [panelCode, stripTsComments(table), stripTsComments(summary)]) {
    assert.doesNotMatch(src, /window\.daman|ipcRenderer|from '[^']*app\/server|from '[^']*app\/electron|@shared\//, 'panel/table/summary must be pure presentational');
  }
  assert.doesNotMatch(all, /sales:create|createSale|checkout|queueMessage|sendMessage|followup:create|createFollowupTask|cashboxService|addCustomerPayment|adjustLoyalty/i);
  for (const api of ['setInterval', 'requestAnimationFrame']) assert.equal(all.includes(api), false, `forbidden timer: ${api}`);
});
