import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 117E guard: the voice experience is a VISUAL stub only. No microphone, no STT/TTS, no recorder, no
// AudioContext, no service, no execution. Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-voice-visual-stub guard');
}
const ROOT = repoRoot();
const BASE = 'app/ui/modules/copilot';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

const panel = read(`${BASE}/CopilotVoicePanel.tsx`);
const transcript = read(`${BASE}/CopilotTranscriptPreview.tsx`);
const pushToTalk = read(`${BASE}/CopilotPushToTalkStub.tsx`);
const indicator = read(`${BASE}/CopilotVoiceStateIndicator.tsx`);
const VOICE_FILES = ['CopilotVoicePanel.tsx', 'CopilotTranscriptPreview.tsx', 'CopilotPushToTalkStub.tsx', 'CopilotVoiceStateIndicator.tsx'];
const allCode = VOICE_FILES.map((f) => stripTsComments(read(`${BASE}/${f}`))).join('\n');

test('voice components exist', () => {
  assert.match(panel, /export function CopilotVoicePanel\(/);
  assert.match(transcript, /export function CopilotTranscriptPreview\(/);
  assert.match(pushToTalk, /export function CopilotPushToTalkStub\(/);
  assert.match(indicator, /export function CopilotVoiceStateIndicator\(/);
});

test('required Arabic labels present', () => {
  assert.ok(allCode.includes('الصوت غير مفعل بعد'), 'disabled label missing');
  assert.ok(allCode.includes('الصوت قريبًا'), 'coming-soon label missing');
  assert.ok(transcript.includes('معاينة النص الصوتي'), 'transcript label missing');
  assert.ok(transcript.includes('سيظهر النص هنا بعد تفعيل الصوت'), 'transcript empty-state missing');
  assert.ok(panel.includes('لا تنفيذ بالأوامر الصوتية بدون موافقة'), 'voice safety note missing');
  assert.ok(pushToTalk.includes('اضغط للتحدث'), 'push-to-talk label missing');
});

test('voice state indicator labels present', () => {
  for (const s of ['جاهز', 'استماع تجريبي', 'تحويل النص', 'يفكّر', 'يتحدث', 'ينتظر الموافقة', 'الصوت غير مفعل بعد']) {
    assert.ok(indicator.includes(s), `state label missing: ${s}`);
  }
});

test('push-to-talk is disabled (stub only)', () => {
  assert.match(pushToTalk, /<button[\s\S]*?disabled[\s\S]*?>/, 'push-to-talk must be disabled');
  assert.doesNotMatch(pushToTalk, /onClick/, 'stub must have no click handler');
});

test('NO microphone / STT / TTS / recorder / audio APIs', () => {
  for (const api of ['navigator.mediaDevices', 'getUserMedia', 'SpeechRecognition', 'webkitSpeechRecognition', 'MediaRecorder', 'AudioContext', 'webkitAudioContext', 'speechSynthesis', 'new Audio(']) {
    assert.equal(allCode.includes(api), false, `forbidden audio/STT API present: ${api}`);
  }
});

test('NO bridge / backend / fetch / LLM / execution / timers', () => {
  assert.doesNotMatch(allCode, /window\.daman|ipcRenderer|from '[^']*app\/server|from '[^']*app\/electron|@shared\//);
  assert.doesNotMatch(allCode, /\bfetch\s*\(|axios|openai|anthropic|gemini|ollama/i);
  assert.doesNotMatch(allCode, /importProductsFromSession|executeProductImageAttachSession|pickProductMedia|addProductMedia|createSale|checkout|queueMessage|sendMessage/i);
  assert.doesNotMatch(allCode, /useEffect|setInterval|setTimeout|requestAnimationFrame/, 'no timers / auto execution');
});

test('no reversed/corrupted Arabic in the voice components', () => {
  for (const r of ['دعب لعفم ريغ توصلا', 'ابيرق توصلا', 'يتوصلا صنلا هنياعم', 'ثدحتلل طغضا']) {
    assert.equal(allCode.includes(r), false, `reversed Arabic present: ${r}`);
  }
});
