import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 115F guard: the Copilot product-import PREVIEW is orchestration-only. It calls ONLY the existing
// read-only analyze bridge (analyzeProductsImportFromDialog) and NEVER the executor / product mutation /
// media attach / DB write. Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-import-preview guard');
}
const ROOT = repoRoot();
const BASE = 'app/ui/modules/copilot';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

const hook = read(`${BASE}/useCopilotImportPreview.ts`);
const view = read(`${BASE}/CopilotImportPreview.tsx`);
const bothCode = `${stripTsComments(hook)}\n${stripTsComments(view)}`;

test('preview hook + component exist', () => {
  assert.match(view, /export function CopilotImportPreview\(/);
  assert.match(hook, /export function useCopilotImportPreview\(/);
});

test('uses ONLY the session analyze + session execute bridges', () => {
  assert.match(stripTsComments(hook), /window\.daman\.analyzeProductsImportSessionFromDialog\(\)/, 'must call the session analyze bridge');
  assert.match(stripTsComments(hook), /window\.daman\.importProductsFromSession\(/, 'must call the session execute bridge');
  // only the two session bridges are allowed — no other window.daman call (e.g. the dialog executor)
  const noSafe = bothCode
    .replace(/window\.daman\.analyzeProductsImportSessionFromDialog/g, '')
    .replace(/window\.daman\.importProductsFromSession/g, '');
  assert.doesNotMatch(noSafe, /window\.daman/, 'only the session bridges are allowed');
});

test('NO executor / product mutation / media attach / sale / checkout', () => {
  assert.doesNotMatch(bothCode, /importProductsFromDialog|importProductsFromFiles|analyzeProductsImportFromFiles/i, 'no import executor / service-level analyze');
  assert.doesNotMatch(bothCode, /addProductMedia|createProduct|updateProduct/i, 'no product/media mutation');
  assert.doesNotMatch(bothCode, /sales:create|createSale|checkout/i);
  assert.doesNotMatch(bothCode, /queueMessage|processQueue|sendQueueItemNow|sendMessage|sendMessageWithAttachment/i);
  assert.doesNotMatch(bothCode, /followup:create|createFollowupTask/i);
  assert.doesNotMatch(bothCode, /INSERT INTO|UPDATE\s+\w+\s+SET|DELETE FROM|adjustLoyalty|addCustomerPayment|cashboxService/i);
});

test('no direct backend service import / no DB / no autonomous timers (type import allowed)', () => {
  assert.doesNotMatch(bothCode, /from '[^']*app\/server|from '[^']*app\/electron/, 'no backend service import');
  assert.doesNotMatch(bothCode, /\bfetch\s*\(|@tanstack\/react-query|useQuery|useMutation/);
  assert.doesNotMatch(bothCode, /localStorage|indexedDB|FileReader|FormData|createObjectURL|new Blob\(/i);
  for (const api of ['setInterval', 'requestAnimationFrame']) {
    assert.equal(bothCode.includes(api), false, `forbidden timer present: ${api}`);
  }
});

test('preview keeps the analyze trigger; execution is gated in the execution panel', () => {
  assert.ok(view.includes('اختيار ملف للمعاينة'), 'preview trigger missing');
  assert.ok(view.includes('المعاينة لا تنفّذ شيئًا'), 'preview safety note missing');
  // the preview hosts the execution panel but never imports directly (no dialog/files executor here)
  assert.doesNotMatch(view, /importProductsFromDialog|importProductsFromFiles/i, 'no direct executor in the preview');
});
