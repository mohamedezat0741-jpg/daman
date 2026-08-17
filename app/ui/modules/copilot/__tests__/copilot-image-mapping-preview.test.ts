import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 115H guard: the Copilot image-mapping preview is heuristic, UI-only. It derives suggested image
// names from rows and performs NO media write, NO file save/copy, NO upload, NO addProductMedia, NO product
// mutation. Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-image-mapping-preview guard');
}
const ROOT = repoRoot();
const BASE = 'app/ui/modules/copilot';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

const preview = read(`${BASE}/CopilotImageMappingPreview.tsx`);
const table = read(`${BASE}/CopilotImageMappingTable.tsx`);
const summary = read(`${BASE}/CopilotImageMappingSummary.tsx`);
const allCode = [preview, table, summary].map(stripTsComments).join('\n');

test('image-mapping components exist', () => {
  assert.match(preview, /export function CopilotImageMappingPreview\(/);
  assert.match(table, /export function CopilotImageMappingTable\(/);
  assert.match(summary, /export function CopilotImageMappingSummary\(/);
});

test('required preview-only texts present', () => {
  const joined = `${preview}\n${table}\n${summary}`;
  for (const s of ['معاينة ربط صور المنتجات', 'هذه معاينة فقط', 'لا يتم حفظ صور', 'لا يتم ربطها بالمنتجات', 'التنفيذ غير متاح في هذه المرحلة', 'ربط الصور لاحقًا بعد الموافقة']) {
    assert.ok(joined.includes(s), `required text missing: ${s}`);
  }
});

test('the "ربط الصور" control is disabled (no active attach)', () => {
  const m = preview.match(/<button[\s\S]*?ربط الصور لاحقًا بعد الموافقة[\s\S]*?<\/button>/);
  assert.ok(m, 'mapping button not found');
  assert.match(m![0], /disabled/, 'mapping button must be disabled');
});

test('NO media write / executor / product mutation', () => {
  assert.doesNotMatch(allCode, /addProductMedia|importProductsFromDialog|importProductsFromFiles|analyzeProductsImportFromFiles/i);
  assert.doesNotMatch(allCode, /createProduct|updateProduct/i);
});

test('NO file save/copy/fs/object-url/blob/reader/formdata/file-input/drag', () => {
  assert.doesNotMatch(allCode, /writeFile|copyFile|\bfs\b|mkdir|createObjectURL|new Blob\(|FileReader|FormData/i);
  assert.doesNotMatch(allCode, /type=["']file["']|onDrop|onDragOver/i);
});

test('NO bridge / backend / shared import / new IPC-preload', () => {
  assert.doesNotMatch(allCode, /window\.daman|ipcRenderer|ipcMain|preload/i);
  assert.doesNotMatch(allCode, /from '[^']*app\/server|from '[^']*app\/electron|@shared\//);
});

test('NO sale / queue / followup / financial mutation / timers / approval-submit', () => {
  assert.doesNotMatch(allCode, /sales:create|createSale|checkout/i);
  assert.doesNotMatch(allCode, /queueMessage|processQueue|sendQueueItemNow|sendMessage|sendMessageWithAttachment/i);
  assert.doesNotMatch(allCode, /followup:create|createFollowupTask/i);
  assert.doesNotMatch(allCode, /INSERT INTO|UPDATE\s+\w+\s+SET|DELETE FROM|adjustLoyalty|addCustomerPayment|cashboxService/i);
  assert.doesNotMatch(allCode, /requestApprovalNow|submitApproval|approveExecution|executeImport|applyImport/i);
  for (const api of ['setInterval', 'requestAnimationFrame']) assert.equal(allCode.includes(api), false, `forbidden timer: ${api}`);
});
