import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Phase 117H guard: local transcript injection is UI-only and feeds the SAME intent-draft pipeline as typed
// input. NO microphone, NO audio, NO STT, NO execution. Source-content checks only.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-local-transcript-injection guard');
}
const ROOT = repoRoot();
const BASE = 'app/ui/modules/copilot';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

const hook = read(`${BASE}/useCopilotTranscriptInjection.ts`);
const injectionPanel = read(`${BASE}/CopilotTranscriptInjectionPanel.tsx`);
const voicePanel = read(`${BASE}/CopilotVoicePanel.tsx`);
const shell = read(`${BASE}/CopilotExperienceShell.tsx`);
const FILES = ['useCopilotTranscriptInjection.ts', 'CopilotTranscriptInjectionPanel.tsx', 'CopilotVoicePanel.tsx'];
const allCode = FILES.map((f) => stripTsComments(read(`${BASE}/${f}`))).join('\n');

test('transcript injection panel + hook exist', () => {
  assert.match(injectionPanel, /export function CopilotTranscriptInjectionPanel\(/);
  assert.match(hook, /export function useCopilotTranscriptInjection\(/);
});

test('voice panel accepts onTranscriptSubmit and shell wires the single submit path', () => {
  assert.match(voicePanel, /onTranscriptSubmit/, 'voice panel must accept onTranscriptSubmit');
  // Phase 117M: the injection panel now feeds the review step (reviewTranscript); the review hook is wired
  // to onTranscriptSubmit, so a confirmed transcript still reaches the same intent-draft pipeline.
  assert.match(voicePanel, /useCopilotVoiceCommandDraft\(onTranscriptSubmit\)/, 'voice panel must route onTranscriptSubmit through the review pipeline');
  assert.match(voicePanel, /<CopilotTranscriptInjectionPanel onTranscriptSubmit=\{reviewTranscript\}/, 'transcript injection must feed the review step');
  // Natural Conversation: the shell's single submit path is submitTurn, which STILL calls addIntentDraft
  // (unchanged intent → preview → approval pipeline) and additionally routes the same text into the one
  // conversation pipeline. Typed text and voice differ only by inputMode — there is no second brain.
  assert.match(shell, /<CopilotVoicePanel onTranscriptSubmit=\{\(text\) => submitTurn\(text, 'voice'\)\}/, 'shell must pass the single submit path to the voice panel');
  assert.match(shell, /const submitTurn = \([\s\S]{0,120}?addIntentDraft\(text\);/, 'submitTurn must still feed the intent-draft pipeline');
  assert.match(shell, /conversation\.submit\(text, inputMode\)/, 'submitTurn must route the same text into the conversation pipeline');
  assert.match(shell, /<CopilotInputDock onSubmit=\{\(text\) => submitTurn\(text, 'text'\)\}/, 'typed text must use the same submit path');
});

test('required Arabic labels present', () => {
  for (const s of ['اختبار النص الصوتي', 'اكتب نصًا كأنه ناتج من الصوت', 'استخدام النص كأمر', 'مسح النص', 'هذا اختبار محلي بدون صوت', 'لا يوجد تسجيل صوتي', 'لا يوجد STT في هذه المرحلة']) {
    assert.ok(injectionPanel.includes(s), `label missing: ${s}`);
  }
});

test('transcript statuses exist', () => {
  for (const s of ['empty', 'editing', 'ready', 'submitted', 'cleared']) assert.ok(hook.includes(`'${s}'`), `transcript status missing: ${s}`);
});

test('empty transcript cannot submit; submit forwards text', () => {
  assert.match(injectionPanel, /disabled=\{!canSubmit\}/, 'submit must be disabled when empty');
  assert.match(hook, /if \(onSubmit\) onSubmit\(text\)/, 'submit must forward trimmed text to onSubmit');
  assert.match(hook, /if \(!text\) return/, 'empty text must not submit');
});

test('NO mic / permission / STT / TTS / audio APIs', () => {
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
