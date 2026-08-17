import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCopilotDisabledTtsAdapter } from '../voice/copilotDisabledTtsAdapter';
import { getDefaultCopilotTtsProviderConfig } from '../voice/copilotTtsProviderConfig';
import { getCopilotTtsProviderRegistry, getCopilotTtsProviderMeta, isCopilotTtsProviderUsable } from '../voice/copilotTtsProviderRegistry';

// Phase 117L guard: TTS is an interface/contract + DISABLED mock + visual-only control. No real audio:
// no speechSynthesis.speak, no SpeechSynthesisUtterance, no Audio/AudioContext, no provider, no backend.
// This guard scans the voice/ subdirectory explicitly (module-wide copilot guards are non-recursive).

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-tts-disabled-contract guard');
}
const ROOT = repoRoot();
const COPILOT = 'app/ui/modules/copilot';
const VOICE = `${COPILOT}/voice`;
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const types = read(`${VOICE}/copilotTtsAdapter.types.ts`);
const config = read(`${VOICE}/copilotTtsProviderConfig.ts`);
const control = read(`${COPILOT}/CopilotTtsControl.tsx`);
const voiceFiles = readdirSync(resolve(ROOT, VOICE)).filter((f) => f.endsWith('.ts'));
const allVoiceCode = voiceFiles.map((f) => stripTsComments(read(`${VOICE}/${f}`))).join('\n');
const controlCode = stripTsComments(control);

test('TTS adapter + config + input/result types exist', () => {
  assert.match(types, /export interface CopilotTtsAdapter\b/);
  assert.match(types, /export interface CopilotTtsProviderStatus\b/);
  assert.match(types, /export interface CopilotTtsInput\b/);
  assert.match(types, /export interface CopilotTtsResult\b/);
  assert.match(config, /export interface CopilotTtsProviderConfig\b/);
  for (const code of ['TTS_DISABLED', 'TTS_PROVIDER_NOT_CONFIGURED', 'AUDIO_OUTPUT_NOT_ACCEPTED_IN_THIS_PHASE', 'TTS_FAILED']) {
    assert.ok(types.includes(`'${code}'`), `error code missing: ${code}`);
  }
});

test('default TTS config is disabled', () => {
  const c = getDefaultCopilotTtsProviderConfig();
  assert.equal(c.enabled, false);
  assert.equal(c.selectedProvider, 'disabled');
  assert.equal(c.allowExternalProcessing, false);
  assert.equal(c.allowAudioRetention, false);
  assert.equal(c.language, 'ar-EG');
  assert.equal(c.rate, 1);
  assert.equal(c.pitch, 1);
  assert.equal(c.privacyMode, 'local_only');
});

test('disabled adapter status reports not enabled / provider disabled', () => {
  const s = createCopilotDisabledTtsAdapter().getStatus();
  assert.equal(s.enabled, false);
  assert.equal(s.provider, 'disabled');
  assert.equal(s.privacyMode, 'local_only');
  assert.equal(s.supportsArabic, false);
  assert.equal(s.supportsEgyptianDialect, false);
});

test('visual_only speak acknowledges WITHOUT audio; future_audio rejected; stop is safe', async () => {
  const a = createCopilotDisabledTtsAdapter();
  const visual = await a.speak({ text: 'تم', mode: 'visual_only' });
  assert.equal(visual.ok, true);
  assert.equal(visual.spoken, false);
  assert.equal(visual.provider, 'disabled');
  assert.equal(visual.isFinal, true);
  const future = await a.speak({ text: 'تم', mode: 'future_audio' });
  assert.equal(future.ok, false);
  assert.equal(future.errorCode, 'AUDIO_OUTPUT_NOT_ACCEPTED_IN_THIS_PHASE');
  assert.equal(future.isFinal, false);
  await a.stop(); // must resolve without throwing
});

test('registry includes all five providers; only disabled is available/usable', () => {
  const ids = getCopilotTtsProviderRegistry().map((m) => m.id).sort();
  assert.deepEqual(ids, ['browser_speech_synthesis', 'disabled', 'external_api', 'local_tts', 'windows_voice']);
  const c = getDefaultCopilotTtsProviderConfig();
  for (const id of ['browser_speech_synthesis', 'local_tts', 'windows_voice', 'external_api'] as const) {
    const m = getCopilotTtsProviderMeta(id);
    assert.equal(m.enabledByDefault, false, `${id} enabledByDefault must be false`);
    assert.equal(m.availableInThisPhase, false, `${id} availableInThisPhase must be false`);
    assert.equal(isCopilotTtsProviderUsable(c, id), false, `${id} must not be usable`);
  }
  assert.equal(getCopilotTtsProviderMeta('disabled').availableInThisPhase, true);
  assert.equal(isCopilotTtsProviderUsable(c, 'disabled'), true);
});

test('CopilotTtsControl exists with Arabic labels and no audio APIs', () => {
  assert.match(control, /export function CopilotTtsControl\(/);
  for (const s of ['الرد الصوتي', 'TTS غير مفعل', 'تشغيل الرد', 'لن يتم تشغيل صوت في هذه المرحلة', 'الصوت للتوضيح فقط ولا ينفذ أوامر']) {
    assert.ok(control.includes(s), `TTS control label missing: ${s}`);
  }
  assert.match(control, /disabled/, 'play button must be disabled');
});

test('NO real audio / mic / provider / backend in voice/ TTS code or the control', () => {
  const targets = `${allVoiceCode}\n${controlCode}`;
  for (const api of ['speechSynthesis.speak', 'SpeechSynthesisUtterance', 'new Audio(', 'AudioContext', 'webkitAudioContext', 'MediaRecorder', 'navigator.mediaDevices', 'getUserMedia', 'SpeechRecognition', 'webkitSpeechRecognition', 'createObjectURL']) {
    assert.equal(targets.includes(api), false, `forbidden audio/mic API present: ${api}`);
  }
  assert.doesNotMatch(targets, /window\.daman|ipcRenderer|from '[^']*app\/server|from '[^']*app\/electron|@shared\//);
  assert.doesNotMatch(targets, /\bfetch\s*\(|axios|openai|anthropic|gemini|ollama|elevenlabs|piper-tts/i);
  assert.doesNotMatch(targets, /createLocalSttEngine|local-stt-engine|assistant\.transcribeLocalAudio/);
  assert.doesNotMatch(targets, /useEffect|setInterval|setTimeout/);
});
