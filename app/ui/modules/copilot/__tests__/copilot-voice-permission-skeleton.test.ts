import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 117G guard: the voice permission + push-to-talk skeleton is UI-only LOCAL state. It captures NO
// audio, requests NO OS/browser mic permission, and does NOT enable STT/TTS. Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-voice-permission-skeleton guard');
}
const ROOT = repoRoot();
const BASE = 'app/ui/modules/copilot';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

const hook = read(`${BASE}/useCopilotVoicePermission.ts`);
const permissionCard = read(`${BASE}/CopilotVoicePermissionCard.tsx`);
const skeleton = read(`${BASE}/CopilotPushToTalkSkeleton.tsx`);
const panel = read(`${BASE}/CopilotVoicePanel.tsx`);
const FILES = ['useCopilotVoicePermission.ts', 'CopilotVoicePermissionCard.tsx', 'CopilotPushToTalkSkeleton.tsx', 'CopilotVoicePanel.tsx', 'CopilotTranscriptPreview.tsx'];
const allCode = FILES.map((f) => stripTsComments(read(`${BASE}/${f}`))).join('\n');

test('permission hook + permission card + push-to-talk skeleton exist', () => {
  assert.match(hook, /export function useCopilotVoicePermission\(/);
  assert.match(permissionCard, /export function CopilotVoicePermissionCard\(/);
  assert.match(skeleton, /export function CopilotPushToTalkSkeleton\(/);
});

test('required Arabic labels present', () => {
  const joined = `${hook}\n${permissionCard}\n${skeleton}\n${panel}`;
  for (const s of ['إذن الصوت', 'تفعيل تجربة الصوت', 'إلغاء إذن الصوت', 'STT غير مفعل', 'لن يتم تسجيل الصوت في هذه المرحلة', 'اضغط للتحدث', 'اترك الزر للمعالجة', 'النص سيظهر هنا لاحقًا', 'لا تنفيذ بالأوامر الصوتية بدون موافقة']) {
    assert.ok(joined.includes(s), `label missing: ${s}`);
  }
});

test('local permission states + interaction states exist', () => {
  for (const s of ['not_requested', 'granted_local', 'denied_local', 'revoked']) assert.ok(hook.includes(`'${s}'`), `permission state missing: ${s}`);
  for (const s of ['idle', 'press_ready', 'holding_demo', 'released_demo', 'blocked_no_permission', 'disabled_stt']) assert.ok(skeleton.includes(`'${s}'`), `interaction state missing: ${s}`);
});

test('push-to-talk disabled until granted; grant/revoke are local only', () => {
  assert.match(skeleton, /disabled=\{!granted\}/, 'push-to-talk must be disabled until granted');
  assert.match(hook, /setPermissionState\('granted_local'\)/);
  assert.match(hook, /setPermissionState\('revoked'\)/);
});

test('NO real mic / permission / STT / TTS / audio APIs', () => {
  for (const api of ['navigator.permissions', 'navigator.mediaDevices', 'getUserMedia', 'SpeechRecognition', 'webkitSpeechRecognition', 'MediaRecorder', 'AudioContext', 'speechSynthesis', 'new Audio(']) {
    assert.equal(allCode.includes(api), false, `forbidden audio/permission API present: ${api}`);
  }
});

test('NO bridge / backend / fetch / STT engine / execution / timers', () => {
  assert.doesNotMatch(allCode, /window\.daman|ipcRenderer|from '[^']*app\/server|from '[^']*app\/electron|@shared\//);
  assert.doesNotMatch(allCode, /\bfetch\s*\(|axios|openai|anthropic|gemini|ollama/i);
  assert.doesNotMatch(allCode, /assistant\.transcribeLocalAudio|createLocalSttEngine|\.transcribe\(/);
  assert.doesNotMatch(allCode, /importProductsFromSession|executeProductImageAttachSession|pickProductMedia|addProductMedia|createSale|checkout/i);
  assert.doesNotMatch(allCode, /useEffect|setInterval|setTimeout|requestAnimationFrame/, 'no timers / auto execution');
});
