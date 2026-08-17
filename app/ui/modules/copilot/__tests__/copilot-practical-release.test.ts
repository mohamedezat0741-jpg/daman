import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 118 guard: practical Copilot release consolidation. The visible shell is compact + professional;
// voice is de-emphasized to a collapsed secondary panel; the generic UI components carry NO execution,
// no bridge, no audio. Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-practical-release guard');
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
const workspaceFrame = read(`${BASE}/CopilotWorkspaceFrame.tsx`);

// Generic UI components that must stay execution-free (no bridge, no audio, no business mutation).
const GENERIC_UI = [
  'CopilotExperienceShell.tsx', 'CopilotInputDock.tsx', 'CopilotCommandTimeline.tsx', 'CopilotCommandCard.tsx',
  'CopilotIntentPreviewCard.tsx', 'CopilotReadOnlyActionPreviewCard.tsx', 'CopilotReadOnlyActionResultCard.tsx',
  'CopilotWorkspaceFrame.tsx', 'CopilotSafetyBar.tsx', 'CopilotModeChips.tsx', 'CopilotCommandStatusBadge.tsx',
];
const genericCode = GENERIC_UI.map((f) => stripTsComments(read(`${BASE}/${f}`))).join('\n');

test('practical Arabic UI labels are present and source-correct', () => {
  assert.ok(inputDock.includes('ماذا تريد أن أفعل؟'), 'main input prompt missing');
  assert.ok(shell.includes('مسودة فقط'), 'مسودة فقط missing');
  // Phase 119: "معاينة قبل التنفيذ" consolidated into the single safety strip (no duplicate shell line).
  assert.ok((shell + safetyBar).includes('معاينة قبل التنفيذ'), 'معاينة قبل التنفيذ missing');
  assert.ok(safetyBar.includes('لا تنفيذ بدون موافقة'), 'safety line missing');
  assert.ok(workspaceFrame.includes('مساحة المعاينة'), 'preview workspace label missing');
  assert.ok(shell.includes('سجل الأوامر'), 'command log header missing');
  assert.ok(shell.includes('جاهز للمراجعة'), 'ready-for-review status missing');
});

test('voice is de-emphasized into a collapsed secondary panel (قريبًا)', () => {
  assert.match(shell, /<details[\s\S]*<CopilotVoicePanel/, 'voice panel must be inside a collapsed <details>');
  assert.ok(shell.includes('التجربة الصوتية'), 'voice section label missing');
  assert.ok(shell.includes('قريبًا'), 'coming-soon marker missing');
});

test('generic UI components carry NO bridge / network / audio / effect', () => {
  for (const api of ['window.daman', 'ipcRenderer', 'getUserMedia', 'navigator.mediaDevices', 'SpeechRecognition', 'webkitSpeechRecognition', 'MediaRecorder', 'AudioContext', 'speechSynthesis.speak', 'new Audio(']) {
    assert.equal(genericCode.includes(api), false, `forbidden API in generic UI: ${api}`);
  }
  assert.doesNotMatch(genericCode, /\bfetch\s*\(|axios|openai|anthropic|gemini|ollama/i, 'no network/LLM in generic UI');
  assert.doesNotMatch(genericCode, /from '[^']*app\/server|from '[^']*app\/electron|@shared\//, 'no backend/shared import in generic UI');
  assert.doesNotMatch(genericCode, /useEffect/, 'no execution on render in generic UI');
});

test('generic UI has NO business execution / mutation calls', () => {
  // Import/image-attach execution may exist ONLY in the approved hooks (PREVIEW_FILES), never in these.
  assert.doesNotMatch(genericCode, /importProductsFromSession|executeProductImageAttachSession|importProductsFromFiles|addProductMedia|pickProductMedia/);
  assert.doesNotMatch(genericCode, /createSale\(|checkout\(|sales:create|queueMessage\(|sendMessage\(|whatsapp:(queue|send)|createFollowupTask\(|followup:create|addCustomerPayment\(|adjustLoyalty\(|cashboxService/);
});
