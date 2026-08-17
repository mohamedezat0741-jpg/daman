import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 117C guard: the command timeline + smart workspace are UI-only and structural. Components are pure
// presentational; no AI, no STT, no bridge, no execution, no fetch. Source content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-command-timeline guard');
}
const ROOT = repoRoot();
const BASE = 'app/ui/modules/copilot';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

const timeline = read(`${BASE}/CopilotCommandTimeline.tsx`);
const card = read(`${BASE}/CopilotCommandCard.tsx`);
const badge = read(`${BASE}/CopilotCommandStatusBadge.tsx`);
const frame = read(`${BASE}/CopilotWorkspaceFrame.tsx`);
const approval = read(`${BASE}/CopilotApprovalPreviewCard.tsx`);
const result = read(`${BASE}/CopilotResultCard.tsx`);
const TIMELINE_FILES = ['CopilotCommandTimeline.tsx', 'CopilotCommandCard.tsx', 'CopilotCommandStatusBadge.tsx', 'CopilotWorkspaceFrame.tsx', 'CopilotApprovalPreviewCard.tsx', 'CopilotResultCard.tsx', 'CopilotEmptyCommandState.tsx'];
const allCode = TIMELINE_FILES.map((f) => stripTsComments(read(`${BASE}/${f}`))).join('\n');

test('timeline + card + workspace + approval + result components exist', () => {
  assert.match(timeline, /export function CopilotCommandTimeline\(/);
  assert.match(card, /export function CopilotCommandCard\(/);
  assert.match(badge, /export function CopilotCommandStatusBadge\(/);
  assert.match(frame, /export function CopilotWorkspaceFrame\(/);
  assert.match(approval, /export function CopilotApprovalPreviewCard\(/);
  assert.match(result, /export function CopilotResultCard\(/);
});

test('required Arabic labels present', () => {
  for (const s of ['تم الفهم', 'المعاينة جاهزة', 'ينتظر الموافقة', 'تم التنفيذ', 'متوقف', 'ملغي']) {
    assert.ok(badge.includes(s), `status label missing: ${s}`);
  }
  assert.ok(frame.includes('مساحة المعاينة'), 'workspace header missing');
  assert.ok(approval.includes('هذا الإجراء يحتاج موافقة'), 'approval text missing');
});

test('no reversed/corrupted Arabic in the timeline components', () => {
  for (const r of ['مهفلا مت', 'ةزهاج ةنياعملا', 'ةقفاوملا رظتني', 'ةنياعملا ةحاسم', 'ةقفاوم جاتحي ءارجإلا اذه']) {
    assert.equal(allCode.includes(r), false, `reversed Arabic present: ${r}`);
  }
});

test('no backend/electron/shared/bridge/fetch/AI in the timeline components', () => {
  assert.doesNotMatch(allCode, /from '[^']*app\/server|from '[^']*app\/electron|@shared\//, 'no backend/shared import');
  assert.doesNotMatch(allCode, /window\.daman|ipcRenderer/, 'no bridge calls');
  assert.doesNotMatch(allCode, /\bfetch\s*\(|axios|@tanstack\/react-query|useQuery|useMutation/, 'no API/data calls');
  assert.doesNotMatch(allCode, /useEffect/, 'no execution on render');
});

test('no execution bridge calls / media / mutation in the timeline components', () => {
  assert.doesNotMatch(allCode, /importProductsFromSession|executeProductImageAttachSession|importProductsFromDialog|importProductsFromFiles|pickProductMedia|addProductMedia/i);
  assert.doesNotMatch(allCode, /createProduct|updateProduct|sales:create|createSale|checkout|queueMessage|sendMessage|followup:create|cashboxService|addCustomerPayment/i);
});

test('no microphone / STT / recorder APIs in the timeline components', () => {
  for (const api of ['navigator.mediaDevices', 'getUserMedia', 'SpeechRecognition', 'webkitSpeechRecognition', 'MediaRecorder', 'createObjectURL', 'new Audio(']) {
    assert.equal(allCode.includes(api), false, `forbidden audio/STT API present: ${api}`);
  }
});
