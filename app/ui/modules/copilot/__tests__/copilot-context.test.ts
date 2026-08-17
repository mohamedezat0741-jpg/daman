import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 115C guard: the DAMAN Copilot context provider is UI-only and READ-ONLY. It derives page context
// from the router pathname only — no store/service/DB/bridge/fetch, no mutation. Source-content checks.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-context guard');
}
const ROOT = repoRoot();
const BASE = 'app/ui/modules/copilot';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

const provider = read(`${BASE}/CopilotContextProvider.tsx`);
const hook = read(`${BASE}/useCopilotContext.ts`);
const chips = read(`${BASE}/CopilotContextChips.tsx`);
// The product-import preview files legitimately use the existing read-only analyze bridge (Phase 115F);
// they are covered by copilot-import-preview.test.ts, so exclude them from this module-wide scan.
const PREVIEW_FILES = new Set(['useCopilotImportPreview.ts', 'CopilotImportPreview.tsx', 'useCopilotImageAttachSession.ts', 'useCopilotReadOnlyDataSnapshot.ts', 'CopilotReadOnlyActionPreviewCard.tsx']);
const files = readdirSync(resolve(ROOT, BASE)).filter((f) => (f.endsWith('.tsx') || f.endsWith('.ts')) && !PREVIEW_FILES.has(f));
const allCode = files.map((f) => stripTsComments(read(`${BASE}/${f}`))).join('\n');

test('provider + hook exist and use the router only', () => {
  assert.match(provider, /export function CopilotContextProvider\(/);
  assert.match(hook, /export function useCopilotContext\(/);
  assert.match(provider, /useLocation\(\)/);
  assert.match(provider, /location\.pathname/);
});

test('route mapping covers the key modules', () => {
  for (const m of ['/pos', '/products', '/inventory', '/customers', '/repairs', '/followup-center', '/whatsapp', '/reports']) {
    assert.ok(provider.includes(`'${m}'`), `route mapping missing: ${m}`);
  }
});

test('context is read-only (isReadOnly: true)', () => {
  assert.match(hook, /isReadOnly:\s*true/);
  assert.match(provider, /isReadOnly:\s*true/);
});

test('chips render currentRoute / currentModule / pageLabel', () => {
  assert.match(chips, /ctx\.currentRoute/);
  assert.match(chips, /ctx\.currentModule/);
  assert.match(chips, /ctx\.pageLabel/);
  assert.ok(chips.includes('السياق للقراءة فقط ولا يسمح بتنفيذ أو تعديل البيانات'), 'read-only safety text missing');
});

test('no bridge / fetch / react-query / persistence / backend coupling', () => {
  assert.doesNotMatch(allCode, /window\.daman|ipcRenderer|ipcMain|preload/i);
  assert.doesNotMatch(allCode, /\bfetch\s*\(|@tanstack\/react-query|useQuery|useMutation/);
  assert.doesNotMatch(allCode, /localStorage|indexedDB/i);
  assert.doesNotMatch(allCode, /from '[^']*app\/server|from '[^']*app\/electron/);
});

test('no upload / execution / mutation channels', () => {
  assert.doesNotMatch(allCode, /type=["']file["']|FileReader|FormData|onDrop/i);
  assert.doesNotMatch(allCode, /queueMessage|processQueue|sendQueueItemNow|sendMessage|sendMessageWithAttachment/i);
  assert.doesNotMatch(allCode, /followup:create|createFollowupTask|sales:create|createSale|checkout/i);
  assert.doesNotMatch(allCode, /importProductsFromFiles|analyzeProductsImportFromFiles|addProductMedia/i);
  assert.doesNotMatch(allCode, /INSERT INTO|UPDATE\s+\w+\s+SET|DELETE FROM|adjustLoyalty|addCustomerPayment|cashboxService/i);
});

test('no background polling / autonomous timers', () => {
  for (const api of ['setInterval', 'setTimeout', 'requestAnimationFrame']) {
    assert.equal(allCode.includes(api), false, `forbidden timer present: ${api}`);
  }
});
