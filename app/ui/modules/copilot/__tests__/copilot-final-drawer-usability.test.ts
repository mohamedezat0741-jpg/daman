import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 120 guard: final drawer usability polish (UI-only). The drawer must feel like an active assistant,
// not a long log: only the latest command/result is primary ("الأمر الحالي"); older commands fold into a
// collapsed "سجل الأوامر السابق (N)" history; workspace / import-image-attach / voice stay collapsed but
// reachable; read-only + blocked hierarchy stays clear; no execution, no bridge, no audio. Source checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-final-drawer-usability guard');
}
const ROOT = repoRoot();
const BASE = 'app/ui/modules/copilot';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

const shell = read(`${BASE}/CopilotExperienceShell.tsx`);
const timeline = read(`${BASE}/CopilotCommandTimeline.tsx`);
const card = read(`${BASE}/CopilotCommandCard.tsx`);
const intentPreview = read(`${BASE}/CopilotIntentPreviewCard.tsx`);
const workspaceFrame = read(`${BASE}/CopilotWorkspaceFrame.tsx`);
const readOnlyPreview = read(`${BASE}/CopilotReadOnlyActionPreviewCard.tsx`);
const readOnlyResult = read(`${BASE}/CopilotReadOnlyActionResultCard.tsx`);

// UI components changed / owned by this phase — these must stay execution-free.
const CHANGED_UI = ['CopilotExperienceShell.tsx', 'CopilotCommandTimeline.tsx', 'CopilotCommandCard.tsx', 'CopilotIntentPreviewCard.tsx', 'CopilotWorkspaceFrame.tsx'];
const changedCode = CHANGED_UI.map((f) => stripTsComments(read(`${BASE}/${f}`))).join('\n');

const shellAndTimeline = shell + '\n' + timeline;

test('latest command is the primary focus ("الأمر الحالي")', () => {
  assert.ok(shellAndTimeline.includes('الأمر الحالي'), 'current-command label missing');
});

test('older commands fold into a collapsed "سجل الأوامر السابق" history', () => {
  assert.ok(shellAndTimeline.includes('سجل الأوامر السابق'), 'previous-history label missing');
  // history must be a collapsible <details> (in the shell drafts history and/or the timeline)
  assert.match(shellAndTimeline, /<details[\s\S]*سجل الأوامر السابق/, 'previous history must be inside a collapsed <details>');
});

test('command cards are compact (title + status badge; heavy request/context lines removed)', () => {
  assert.match(card, /export function CopilotCommandCard\(/);
  assert.equal(card.includes('الطلب:'), false, 'command card must drop the heavy request line');
  assert.equal(card.includes('contextChips.map'), false, 'command card must drop the context chips row');
  assert.match(card, /CopilotCommandStatusBadge status=\{card\.status\}/, 'status badge must remain');
  // active draft card also compact (no heavy request/summary/chips block)
  assert.match(intentPreview, /export function CopilotIntentPreviewCard\(/);
  assert.equal(intentPreview.includes('الطلب:'), false, 'intent preview card must drop the heavy request line');
  assert.equal(intentPreview.includes('مسودة محلية'), false, 'intent preview card must drop the extra chips');
});

test('workspace stays reachable and labelled', () => {
  assert.ok(workspaceFrame.includes('مساحة المعاينة'), 'workspace label missing');
  assert.ok(workspaceFrame.includes('استيراد وربط صور المنتجات'), 'import/image attach label missing');
});

test('import/image attach remains collapsed (<details>) but reachable', () => {
  assert.match(workspaceFrame, /<details[\s\S]*\{children\}/, 'import/image attach must be inside a collapsed <details>');
});

test('voice remains collapsed (<details>) and secondary', () => {
  assert.match(shell, /<details[\s\S]*<CopilotVoicePanel/, 'voice must stay inside a collapsed <details>');
  assert.ok(shell.includes('التجربة الصوتية قريبًا'), 'voice secondary label missing');
});

test('read-only result stays clear inside the active command flow', () => {
  assert.ok(readOnlyResult.includes('نتيجة المعاينة'), 'result header missing');
  assert.ok(readOnlyResult.includes('لا يوجد تعديل على البيانات'), 'result safety missing');
});

test('blocked intent hierarchy stays clear', () => {
  for (const s of ['غير مدعوم للتنفيذ الآن', 'هذا الأمر يحتاج مرحلة تنفيذ منفصلة', 'لا يوجد تنفيذ في هذه المرحلة']) {
    assert.ok(readOnlyPreview.includes(s), `blocked label missing: ${s}`);
  }
});

test('changed UI carries NO bridge / network / audio / STT / TTS', () => {
  for (const api of ['window.daman', 'ipcRenderer', 'getUserMedia', 'navigator.mediaDevices', 'SpeechRecognition', 'webkitSpeechRecognition', 'MediaRecorder', 'AudioContext', 'speechSynthesis.speak', 'new Audio(', 'assistant.transcribeLocalAudio']) {
    assert.equal(changedCode.includes(api), false, `forbidden API in changed UI: ${api}`);
  }
  assert.doesNotMatch(changedCode, /\bfetch\s*\(|axios|openai|anthropic|gemini|ollama/i, 'no network/LLM');
  assert.doesNotMatch(changedCode, /from '[^']*app\/server|from '[^']*app\/electron|@shared\//, 'no backend/shared import');
});

test('changed UI carries NO execution behavior (no effects, no business mutation)', () => {
  assert.doesNotMatch(changedCode, /useEffect/, 'no execution on render');
  assert.doesNotMatch(changedCode, /importProductsFromSession|executeProductImageAttachSession|importProductsFromFiles|addProductMedia|pickProductMedia/, 'no import/image execution bridge in generic UI');
  assert.doesNotMatch(changedCode, /createSale\(|checkout\(|sales:create|queueMessage\(|sendMessage\(|whatsapp:(queue|send)|createFollowupTask\(|followup:create|addCustomerPayment\(|adjustLoyalty\(|cashboxService/, 'no business execution calls');
});
