import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 115E guard: the DAMAN Copilot upload zone is a STATIC visual stub. No file input, no drag/drop, no
// reader/form-data/blob/object-url, no upload, no parsing, no import/media service. Source-content checks.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-upload-stub guard');
}
const ROOT = repoRoot();
const BASE = 'app/ui/modules/copilot';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

const upload = read(`${BASE}/CopilotUploadPlaceholder.tsx`);
const uploadCode = stripTsComments(upload);
// The product-import preview files legitimately use the existing read-only analyze bridge (Phase 115F);
// they are covered by copilot-import-preview.test.ts, so exclude them from this module-wide scan.
const PREVIEW_FILES = new Set(['useCopilotImportPreview.ts', 'CopilotImportPreview.tsx', 'useCopilotImageAttachSession.ts', 'useCopilotReadOnlyDataSnapshot.ts', 'CopilotReadOnlyActionPreviewCard.tsx']);
const files = readdirSync(resolve(ROOT, BASE)).filter((f) => (f.endsWith('.tsx') || f.endsWith('.ts')) && !PREVIEW_FILES.has(f));
const allCode = files.map((f) => stripTsComments(read(`${BASE}/${f}`))).join('\n');

test('upload stub exists with the required headings + safety text', () => {
  assert.match(upload, /export function CopilotUploadPlaceholder\(/);
  for (const s of ['استيراد المنتجات والصور', 'بدون تنفيذ أو إنشاء منتجات', 'ملف المنتجات', 'ربط الصور', 'تحقق قبل الموافقة']) {
    assert.ok(upload.includes(s), `required text missing: ${s}`);
  }
});

test('disabled file/image buttons are present and disabled', () => {
  assert.ok(upload.includes('اختيار ملف'), 'اختيار ملف button missing');
  assert.ok(upload.includes('اختيار صور'), 'اختيار صور button missing');
  // every <button> in the stub is disabled
  const buttons = upload.match(/<button[\s\S]*?>/g) || [];
  assert.ok(buttons.length > 0, 'expected disabled buttons');
  for (const b of buttons) assert.match(b, /disabled/, `button not disabled: ${b}`);
});

test('NO real file handling anywhere in the module (code)', () => {
  assert.doesNotMatch(allCode, /type=["']file["']/i, 'no file input');
  assert.doesNotMatch(allCode, /onDrop|onDragOver|onDragEnter|ondrop/i, 'no drag/drop handlers');
  assert.doesNotMatch(allCode, /FileReader|FormData|URL\.createObjectURL|new Blob\(/i, 'no reader/formdata/blob/objecturl');
});

test('no backend / bridge / fetch / react-query / persistence', () => {
  assert.doesNotMatch(allCode, /window\.daman|ipcRenderer/i);
  assert.doesNotMatch(allCode, /\bfetch\s*\(|@tanstack\/react-query|useQuery|useMutation/);
  assert.doesNotMatch(allCode, /localStorage|indexedDB/i);
  assert.doesNotMatch(allCode, /from '[^']*app\/server|from '[^']*app\/electron/);
});

test('no import / media / execution / mutation channels', () => {
  assert.doesNotMatch(allCode, /analyzeProductsImportFromFiles|importProductsFromFiles|addProductMedia/i);
  assert.doesNotMatch(allCode, /queueMessage|processQueue|sendQueueItemNow|sendMessage|sendMessageWithAttachment/i);
  assert.doesNotMatch(allCode, /followup:create|createFollowupTask|sales:create|createSale|checkout/i);
  assert.doesNotMatch(allCode, /INSERT INTO|UPDATE\s+\w+\s+SET|DELETE FROM|adjustLoyalty|addCustomerPayment|cashboxService/i);
});

test('no timers / background loops', () => {
  for (const api of ['setInterval', 'requestAnimationFrame']) {
    assert.equal(uploadCode.includes(api), false, `forbidden timer present: ${api}`);
  }
});
