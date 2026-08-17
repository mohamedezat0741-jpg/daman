import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 115D guard: the DAMAN Copilot chat is a LOCAL, UI-only mock. Messages live in React state only —
// no AI call, no bridge, no fetch, no persistence, no execution. Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-chat guard');
}
const ROOT = repoRoot();
const BASE = 'app/ui/modules/copilot';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

const chat = read(`${BASE}/CopilotChat.tsx`);
const lib = read(`${BASE}/CopilotPromptLibrary.tsx`);
// The product-import preview files legitimately use the existing read-only analyze bridge (Phase 115F);
// they are covered by copilot-import-preview.test.ts, so exclude them from this module-wide scan.
const PREVIEW_FILES = new Set(['useCopilotImportPreview.ts', 'CopilotImportPreview.tsx', 'useCopilotImageAttachSession.ts', 'useCopilotReadOnlyDataSnapshot.ts', 'CopilotReadOnlyActionPreviewCard.tsx']);
const files = readdirSync(resolve(ROOT, BASE)).filter((f) => (f.endsWith('.tsx') || f.endsWith('.ts')) && !PREVIEW_FILES.has(f));
const allCode = files.map((f) => stripTsComments(read(`${BASE}/${f}`))).join('\n');

test('chat + prompt library exist and use local state', () => {
  assert.match(chat, /export function CopilotChat\(/);
  assert.match(lib, /export function CopilotPromptLibrary\(/);
  assert.match(chat, /useState/);
});

test('welcome + composer + safety texts present', () => {
  assert.ok(chat.includes('أنا DAMAN Copilot. أستطيع مساعدتك في التحليل وتجهيز المسودات'), 'welcome text missing');
  assert.ok(chat.includes('إرسال للمراجعة'), 'send button text missing');
  assert.ok(chat.includes('>مسح<'), 'clear button text missing');
  assert.ok(chat.includes('هذا الشات محلي'), 'local-safe text missing');
  assert.ok(chat.includes('لا يتم الاتصال بأي خدمة'), 'no-service text missing');
});

test('prompt library contains the required prompts', () => {
  for (const p of ['تحليل مبيعات', 'مراجعة مخاطر المخزون', 'تجهيز مسودة منتجات', 'ربط صور المنتجات', 'تجهيز بيع', 'متابعة عميل', 'مسودة واتساب', 'طلب ترقية قدرة']) {
    assert.ok(lib.includes(p), `prompt missing: ${p}`);
  }
});

test('no bridge / fetch / react-query / persistence / backend', () => {
  assert.doesNotMatch(allCode, /window\.daman|ipcRenderer/i);
  assert.doesNotMatch(allCode, /\bfetch\s*\(|@tanstack\/react-query|useQuery|useMutation/);
  assert.doesNotMatch(allCode, /localStorage|indexedDB/i);
  assert.doesNotMatch(allCode, /from '[^']*app\/server|from '[^']*app\/electron/);
});

test('no upload / execution / mutation channels', () => {
  assert.doesNotMatch(allCode, /type=["']file["']|FileReader|FormData|onDrop/i);
  assert.doesNotMatch(allCode, /queueMessage|processQueue|sendQueueItemNow|sendMessage|sendMessageWithAttachment/i);
  assert.doesNotMatch(allCode, /whatsapp:(queue|send|scheduler)|whatsapp:scheduler-run-due/i);
  assert.doesNotMatch(allCode, /followup:create|createFollowupTask|sales:create|createSale|checkout/i);
  assert.doesNotMatch(allCode, /importProductsFromFiles|analyzeProductsImportFromFiles|addProductMedia/i);
  assert.doesNotMatch(allCode, /INSERT INTO|UPDATE\s+\w+\s+SET|DELETE FROM|adjustLoyalty|addCustomerPayment|cashboxService/i);
});

test('no audio / STT / timers / autonomous loops', () => {
  for (const api of ['SpeechRecognition', 'webkitSpeechRecognition', 'getUserMedia', 'MediaRecorder', 'setInterval', 'requestAnimationFrame']) {
    assert.equal(allCode.includes(api), false, `forbidden API present: ${api}`);
  }
});
