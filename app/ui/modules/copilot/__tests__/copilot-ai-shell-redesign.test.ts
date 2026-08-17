import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 117B guard: the AI-first shell redesign is UI-only and structural. The experience components are
// pure presentational; voice is a disabled stub (NO mic/STT/recorder); no AI/bridge/execution. Source
// content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-ai-shell-redesign guard');
}
const ROOT = repoRoot();
const BASE = 'app/ui/modules/copilot';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

const shell = read(`${BASE}/CopilotExperienceShell.tsx`);
const orb = read(`${BASE}/CopilotVoiceOrb.tsx`);
const inputDock = read(`${BASE}/CopilotInputDock.tsx`);
const safetyBar = read(`${BASE}/CopilotSafetyBar.tsx`);
const drawer = read(`${BASE}/CopilotDrawer.tsx`);
const SHELL_FILES = ['CopilotExperienceShell.tsx', 'CopilotVoiceOrb.tsx', 'CopilotInputDock.tsx', 'CopilotSafetyBar.tsx', 'CopilotModeChips.tsx', 'CopilotCapabilityHints.tsx', 'CopilotSmartWorkspacePlaceholder.tsx', 'CopilotDrawer.tsx'];
const allShellCode = SHELL_FILES.map((f) => stripTsComments(read(`${BASE}/${f}`))).join('\n');

test('redesigned shell components exist and export', () => {
  assert.match(shell, /export function CopilotExperienceShell\(/);
  assert.match(orb, /export function CopilotVoiceOrb\(/);
  assert.match(inputDock, /export function CopilotInputDock\(/);
  assert.match(safetyBar, /export function CopilotSafetyBar\(/);
  assert.match(drawer, /<CopilotExperienceShell onClose=/);
});

test('AI-first strings present (input center, state, safety)', () => {
  assert.ok(inputDock.includes('اتكلم أو اكتب ماذا تريد'), 'main input label missing');
  assert.ok(shell.includes('قراءة وتحليل فقط') || orb.includes('جاهز'), 'state label missing');
  assert.ok(safetyBar.includes('لا تنفيذ بدون موافقة'), 'safety text missing');
});

test('voice is a disabled stub (no enabled voice, clear "coming soon")', () => {
  assert.ok(inputDock.includes('الصوت قريبًا') || inputDock.includes('الصوت غير مفعل بعد'), 'voice stub text missing');
  assert.match(inputDock, /disabled/, 'voice button must be disabled');
});

test('NO microphone / STT / recorder APIs anywhere in the shell', () => {
  for (const api of ['navigator.mediaDevices', 'getUserMedia', 'SpeechRecognition', 'webkitSpeechRecognition', 'MediaRecorder', 'new Audio(', 'createObjectURL']) {
    assert.equal(allShellCode.includes(api), false, `forbidden audio/STT API present: ${api}`);
  }
});

test('NO AI/bridge/backend coupling in the shell components', () => {
  assert.doesNotMatch(allShellCode, /window\.daman|ipcRenderer/, 'no bridge calls in shell');
  assert.doesNotMatch(allShellCode, /from '[^']*app\/server|from '[^']*app\/electron|@shared\//, 'no backend/shared imports in shell');
  assert.doesNotMatch(allShellCode, /useEffect/, 'no execution on render/useEffect');
});

test('NO direct media/execution channels introduced in the shell', () => {
  assert.doesNotMatch(allShellCode, /pickProductMedia|addProductMedia|importProductsFromDialog|importProductsFromFiles/i);
  assert.doesNotMatch(allShellCode, /sales:create|createSale|checkout|queueMessage|sendMessage|followup:create|createFollowupTask|cashboxService|addCustomerPayment|adjustLoyalty/i);
  assert.doesNotMatch(allShellCode, /type=["']file["']|onDrop|onDragOver|FileReader|FormData/i);
  for (const api of ['setInterval', 'requestAnimationFrame']) assert.equal(allShellCode.includes(api), false, `forbidden timer: ${api}`);
});

test('existing functionality kept reachable (workspace hosts upload/import panel)', () => {
  assert.match(drawer, /<CopilotUploadPlaceholder \/>/, 'import/image-attach panel must remain reachable in the drawer');
});

test('117B-HOTFIX-1: no reversed/corrupted Arabic strings in the shell', () => {
  const REVERSED = ['زهاج', 'عمتسي', 'ركّفي', 'ديرت اذام', 'بتكا وأ ملكتا', 'ةقفاوم نودب', 'ذيفنت ال', 'لخاد يكذلا', 'روص طبر', 'تاجتنم داريتسا', 'نوزخملا للح'];
  for (const r of REVERSED) assert.equal(allShellCode.includes(r), false, `reversed Arabic string present: ${r}`);
});

test('117B-HOTFIX-1: correct Arabic copy present', () => {
  for (const s of ['جاهز', 'يستمع', 'يفكّر', 'يتحدث', 'ينتظر الموافقة', 'اتكلم أو اكتب ماذا تريد', 'إرسال للمراجعة', 'لا تنفيذ بدون موافقة', 'مساعدك الذكي داخل DAMAN POS', 'قراءة وتحليل فقط', 'موافقة قبل التنفيذ', 'حلل المخزون', 'استيراد منتجات', 'ربط صور', 'مساحة العمل']) {
    assert.ok(allShellCode.includes(s), `correct Arabic copy missing: ${s}`);
  }
  assert.ok(inputDock.includes('الصوت قريبًا') || inputDock.includes('الصوت غير مفعل بعد'), 'voice stub text missing');
});
