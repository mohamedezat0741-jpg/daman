import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 115B guard: the DAMAN Copilot floating shell is UI-only. It renders a button + drawer + static
// placeholders and does NOTHING functional — no bridge, no upload, no AI, no execution, no backend
// coupling. Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-shell guard');
}
const ROOT = repoRoot();
const BASE = 'app/ui/modules/copilot';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

const button = read(`${BASE}/CopilotFloatingButton.tsx`);
const drawer = read(`${BASE}/CopilotDrawer.tsx`);
const rail = read(`${BASE}/CopilotSafetyRail.tsx`);
const upload = read(`${BASE}/CopilotUploadPlaceholder.tsx`);

// every .tsx/.ts in the module, comment-stripped, for forbidden-token checks
// The product-import preview files legitimately use the existing read-only analyze bridge + @shared types
// (Phase 115F); they are covered by copilot-import-preview.test.ts, so exclude them from this module-wide scan.
const PREVIEW_FILES = new Set(['useCopilotImportPreview.ts', 'CopilotImportPreview.tsx', 'useCopilotImageAttachSession.ts', 'useCopilotReadOnlyDataSnapshot.ts', 'CopilotReadOnlyActionPreviewCard.tsx']);
const files = readdirSync(resolve(ROOT, BASE)).filter((f) => (f.endsWith('.tsx') || f.endsWith('.ts')) && !PREVIEW_FILES.has(f));
const allCode = files.map((f) => stripTsComments(read(`${BASE}/${f}`))).join('\n');

test('floating button + drawer components exist and export', () => {
  assert.match(button, /export function CopilotFloatingButton\(/);
  assert.match(drawer, /export function CopilotDrawer\(/);
  assert.match(button, /<CopilotDrawer open=\{open\} onClose=/);
});

test('safety text present', () => {
  for (const s of ['مسودات فقط', 'موافقة بشرية', 'لا إرسال تلقائي', 'لا تعديل مالي مباشر', 'تنفيذ عبر خدمات DAMAN']) {
    assert.ok(rail.includes(s), `safety text missing: ${s}`);
  }
});

test('upload placeholder present, with no real file handling', () => {
  assert.ok(upload.includes('استيراد المنتجات والصور'), 'upload placeholder heading missing');
});

test('no file upload / drag-drop / reader APIs anywhere in the module (code)', () => {
  assert.doesNotMatch(allCode, /type=["']file["']|type:\s*['"]file['"]/i, 'no file input');
  assert.doesNotMatch(allCode, /onDrop|onDragOver|onDragEnter|ondrop/i, 'no drag/drop handlers');
  assert.doesNotMatch(allCode, /FileReader|FormData|URL\.createObjectURL/, 'no reader/formdata/objecturl');
});

test('no backend / electron / shared / bridge coupling', () => {
  assert.doesNotMatch(allCode, /from '[^']*app\/server|from '[^']*app\/electron|@shared\//, 'no backend/shared import');
  assert.doesNotMatch(allCode, /window\.daman|ipcRenderer|ipcMain|preload/i, 'no bridge/IPC/preload');
});

test('no execution / send / queue / create / import / media channels', () => {
  assert.doesNotMatch(allCode, /queueMessage|processQueue|sendQueueItemNow|sendMessage|sendMessageWithAttachment/i);
  assert.doesNotMatch(allCode, /whatsapp:(queue|send|scheduler)|whatsapp:scheduler-run-due/i);
  assert.doesNotMatch(allCode, /followup:create|createFollowupTask/i);
  assert.doesNotMatch(allCode, /sales:create|createSale|checkout/i);
  assert.doesNotMatch(allCode, /importProductsFromFiles|analyzeProductsImportFromFiles|addProductMedia/i);
  assert.doesNotMatch(allCode, /INSERT INTO|UPDATE\s+\w+\s+SET|DELETE FROM|adjustLoyalty|addCustomerPayment|cashboxService|ledgerService/i);
});

test('no audio / STT / persistence / background loop', () => {
  for (const api of ['SpeechRecognition', 'webkitSpeechRecognition', 'getUserMedia', 'MediaRecorder', 'localStorage', 'indexedDB', 'setInterval', 'setTimeout']) {
    assert.equal(allCode.includes(api), false, `forbidden API present: ${api}`);
  }
});
