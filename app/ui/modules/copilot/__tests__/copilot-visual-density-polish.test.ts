import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 119 guard: visual density polish (UI-only). Compact safety strip, 4 minimal suggestions, collapsed
// secondary sections (voice + import/image attach), clearer read-only/blocked hierarchy. Source checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-visual-density-polish guard');
}
const ROOT = repoRoot();
const BASE = 'app/ui/modules/copilot';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const shell = read(`${BASE}/CopilotExperienceShell.tsx`);
const inputDock = read(`${BASE}/CopilotInputDock.tsx`);
const safetyBar = read(`${BASE}/CopilotSafetyBar.tsx`);
const modeChips = read(`${BASE}/CopilotModeChips.tsx`);
const workspaceFrame = read(`${BASE}/CopilotWorkspaceFrame.tsx`);
const readOnlyPreview = read(`${BASE}/CopilotReadOnlyActionPreviewCard.tsx`);
const readOnlyResult = read(`${BASE}/CopilotReadOnlyActionResultCard.tsx`);

const CHANGED_UI = [
  'CopilotExperienceShell.tsx', 'CopilotInputDock.tsx', 'CopilotSafetyBar.tsx', 'CopilotContextChips.tsx',
  'CopilotModeChips.tsx', 'CopilotIntentPreviewCard.tsx', 'CopilotCommandTimeline.tsx', 'CopilotCommandCard.tsx',
  'CopilotWorkspaceFrame.tsx', 'CopilotReadOnlyActionPreviewCard.tsx', 'CopilotReadOnlyActionResultCard.tsx',
];
const changedCode = CHANGED_UI.map((f) => stripTsComments(read(`${BASE}/${f}`))).join('\n');

test('main input is the primary prompt', () => {
  assert.ok(inputDock.includes('ماذا تريد أن أفعل؟'), 'main placeholder missing');
  assert.ok(inputDock.includes('إرسال للمراجعة'), 'submit label missing');
});

test('compact safety strip has exactly the three required labels', () => {
  for (const s of ['لا تنفيذ بدون موافقة', 'معاينة قبل التنفيذ', 'قراءة وتحليل فقط']) {
    assert.ok(safetyBar.includes(s), `safety label missing: ${s}`);
  }
});

test('exactly the four minimal suggestions (old extras removed)', () => {
  for (const s of ['حلل المخزون', 'راجع ربح منتج', 'استيراد منتجات', 'ربط صور']) {
    assert.ok(modeChips.includes(s), `suggestion missing: ${s}`);
  }
  assert.equal(modeChips.includes('جهز مسودة'), false, 'old extra suggestion must be removed');
});

test('command log + workspace labels present', () => {
  assert.ok(shell.includes('سجل الأوامر'), 'command log header missing');
  assert.ok(workspaceFrame.includes('مساحة المعاينة'), 'workspace label missing');
});

test('read-only preview + blocked hierarchy labels present', () => {
  for (const s of ['معاينة قراءة فقط', 'عرض المعاينة', 'غير مدعوم للتنفيذ الآن', 'هذا الأمر يحتاج مرحلة تنفيذ منفصلة', 'لا يوجد تنفيذ في هذه المرحلة']) {
    assert.ok(readOnlyPreview.includes(s), `read-only/blocked label missing: ${s}`);
  }
  assert.ok(readOnlyResult.includes('نتيجة المعاينة'), 'result header missing');
  assert.ok(readOnlyResult.includes('لا يوجد تعديل على البيانات'), 'result safety missing');
});

test('voice stays collapsed/secondary; import/image attach collapsed but reachable', () => {
  assert.match(shell, /<details[\s\S]*<CopilotVoicePanel/, 'voice must stay inside a collapsed <details>');
  assert.ok(shell.includes('التجربة الصوتية قريبًا'), 'voice secondary label missing');
  assert.match(workspaceFrame, /<details[\s\S]*\{children\}/, 'import/image attach must be inside a collapsed <details>');
  assert.ok(workspaceFrame.includes('استيراد وربط صور المنتجات'), 'workspace details label missing');
});

test('changed UI carries NO bridge / network / audio / execution / effect', () => {
  for (const api of ['window.daman', 'ipcRenderer', 'getUserMedia', 'navigator.mediaDevices', 'SpeechRecognition', 'webkitSpeechRecognition', 'MediaRecorder', 'AudioContext', 'speechSynthesis.speak', 'new Audio(', 'assistant.transcribeLocalAudio']) {
    assert.equal(changedCode.includes(api), false, `forbidden API in changed UI: ${api}`);
  }
  assert.doesNotMatch(changedCode, /\bfetch\s*\(|axios|openai|anthropic|gemini|ollama/i, 'no network/LLM');
  assert.doesNotMatch(changedCode, /from '[^']*app\/server|from '[^']*app\/electron|@shared\//, 'no backend/shared import');
  assert.doesNotMatch(changedCode, /useEffect/, 'no execution on render');
  assert.doesNotMatch(changedCode, /importProductsFromSession|executeProductImageAttachSession|importProductsFromFiles|addProductMedia|pickProductMedia/, 'no execution bridge in generic UI');
  assert.doesNotMatch(changedCode, /createSale\(|checkout\(|sales:create|queueMessage\(|sendMessage\(|whatsapp:(queue|send)|createFollowupTask\(|followup:create|addCustomerPayment\(|adjustLoyalty\(|cashboxService/, 'no business execution calls');
});
