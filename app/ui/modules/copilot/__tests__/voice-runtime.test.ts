import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VoiceRuntimeController } from '../voice/runtime/voiceRuntimeController';
import { createVad } from '../voice/runtime/vad';
import { DEFAULT_COPILOT_VOICE_SETTINGS, normalizeVoiceSettings } from '../voice/runtime/voiceSettings';
import type { MicCapturePort, SttEnginePort, TtsEnginePort, VoiceCapability } from '../voice/runtime/voiceRuntimeTypes';

// Automated verification of the voice runtime STATE MACHINE with fakes (no microphone / no audio needed).
// Real mic capture, real Arabic STT/TTS output, real VAD-from-audio, and real barge-in remain PENDING HARDWARE.

function fakeMic(available = true): MicCapturePort & { started: number; stopped: number; disposed: number } {
  return {
    started: 0, stopped: 0, disposed: 0,
    isDeviceAvailable: () => available,
    async start() { this.started += 1; return available; },
    stop() { this.stopped += 1; },
    dispose() { this.disposed += 1; },
  };
}
function fakeStt(cap: VoiceCapability = 'ready') {
  const h: { onPartial?: (t: string) => void; onFinal?: (t: string) => void; cancelled: number } = { cancelled: 0 };
  const port: SttEnginePort = {
    capability: () => cap, arabicSupported: () => true, streaming: () => true,
    start: (onPartial, onFinal) => { h.onPartial = onPartial; h.onFinal = onFinal; },
    cancel: () => { h.cancelled += 1; },
  };
  return { port, h };
}
function fakeTts(cap: VoiceCapability = 'ready') {
  const h: { spoke: string[]; stopped: number; onDone?: () => void } = { spoke: [], stopped: 0 };
  const port: TtsEnginePort = {
    capability: () => cap, arabicSupported: () => true, streaming: () => false,
    speak: (text, o) => { h.spoke.push(text); h.onDone = o.onDone; },
    stop: () => { h.stopped += 1; },
  };
  return { port, h };
}

test('PTT: activate -> listening -> final transcript commits to the Copilot pipeline (partials never submit)', async () => {
  const mic = fakeMic(); const stt = fakeStt(); const tts = fakeTts();
  const finals: string[] = [];
  const c = new VoiceRuntimeController({ mic, stt: stt.port, tts: tts.port, onFinalTranscript: (t) => finals.push(t) });
  await c.activateMic();
  assert.equal(c.getStatus().state, 'listening');
  stt.h.onPartial?.('عايز أعرف مبيعات');            // partial must NOT submit
  assert.equal(finals.length, 0);
  assert.equal(c.getStatus().partialTranscript, 'عايز أعرف مبيعات');
  c.endSpeech();
  assert.equal(c.getStatus().state, 'transcribing');
  stt.h.onFinal?.('عايز أعرف مبيعات النهارده');       // only final commits
  assert.deepEqual(finals, ['عايز أعرف مبيعات النهارده']);
  assert.equal(c.getStatus().state, 'idle');
});

test('fallback: STT unavailable -> error(STT_UNAVAILABLE); mic unavailable -> error(MIC_UNAVAILABLE)', async () => {
  const noStt = new VoiceRuntimeController({ mic: fakeMic(), stt: fakeStt('unavailable').port, tts: fakeTts().port, onFinalTranscript: () => {} });
  await noStt.activateMic();
  assert.equal(noStt.getStatus().errorCode, 'STT_UNAVAILABLE');
  const noMic = new VoiceRuntimeController({ mic: fakeMic(false), stt: fakeStt().port, tts: fakeTts().port, onFinalTranscript: () => {} });
  await noMic.activateMic();
  assert.equal(noMic.getStatus().errorCode, 'MIC_UNAVAILABLE');
});

test('TTS: speak -> speaking -> done -> idle; muted and unavailable never break Copilot', () => {
  const tts = fakeTts();
  const c = new VoiceRuntimeController({ mic: fakeMic(), stt: fakeStt().port, tts: tts.port, onFinalTranscript: () => {} });
  c.speak('إجمالي مبيعات النهارده 18,430 جنيه');
  assert.equal(c.getStatus().state, 'speaking');
  tts.h.onDone?.();
  assert.equal(c.getStatus().state, 'idle');
  c.setMuted(true); c.speak('كلام تاني');
  assert.equal(tts.h.spoke.length, 1, 'muted must not speak');
  const off = new VoiceRuntimeController({ mic: fakeMic(), stt: fakeStt().port, tts: fakeTts('unavailable').port, onFinalTranscript: () => {} });
  off.speak('x');
  assert.equal(off.getStatus().state, 'idle');    // TTS unavailable -> text only, no error state
});

test('replay re-speaks the last response text (no regeneration)', () => {
  const tts = fakeTts();
  const c = new VoiceRuntimeController({ mic: fakeMic(), stt: fakeStt().port, tts: tts.port, onFinalTranscript: () => {} });
  c.speak('الرد الأول'); tts.h.onDone?.();
  c.replay();
  assert.deepEqual(tts.h.spoke, ['الرد الأول', 'الرد الأول']);
});

test('barge-in: activating mic while speaking stops TTS immediately and switches to listening', async () => {
  const tts = fakeTts();
  const c = new VoiceRuntimeController({ mic: fakeMic(), stt: fakeStt().port, tts: tts.port, onFinalTranscript: () => {} });
  c.speak('مبيعات النهارده وصلت...');
  assert.equal(c.getStatus().state, 'speaking');
  await c.activateMic();                          // user interrupts
  assert.equal(tts.h.stopped >= 1, true, 'TTS must stop on barge-in');
  assert.equal(c.getStatus().state, 'listening');
});

test('stop cancels mic + stt + tts; dispose releases the mic (no zombie audio)', async () => {
  const mic = fakeMic(); const stt = fakeStt(); const tts = fakeTts();
  const c = new VoiceRuntimeController({ mic, stt: stt.port, tts: tts.port, onFinalTranscript: () => {} });
  await c.activateMic();
  c.stop();
  assert.equal(c.getStatus().state, 'idle');
  assert.ok(stt.h.cancelled >= 1 && tts.h.stopped >= 1 && mic.stopped >= 1);
  c.dispose();
  assert.equal(mic.disposed, 1);
});

test('cancelListening discards a partial without committing', async () => {
  const finals: string[] = [];
  const stt = fakeStt();
  const c = new VoiceRuntimeController({ mic: fakeMic(), stt: stt.port, tts: fakeTts().port, onFinalTranscript: (t) => finals.push(t) });
  await c.activateMic();
  stt.h.onPartial?.('حاجة');
  c.cancelListening();
  assert.equal(finals.length, 0);
  assert.equal(c.getStatus().state, 'idle');
});

test('VAD ends speech after tolerant trailing silence and honors the hard cap', () => {
  const vad = createVad({ speechThreshold: 0.1, silenceMs: 1000, minSpeechMs: 200, maxUtteranceMs: 8000 });
  vad.reset();
  assert.equal(vad.push(0.5, 0), false);       // speech
  assert.equal(vad.push(0.5, 300), false);     // still speaking
  assert.equal(vad.push(0.0, 800), false);     // short pause tolerated
  assert.equal(vad.push(0.0, 1400), true);     // >=1000ms trailing silence -> end
  const vad2 = createVad({ speechThreshold: 0.1, silenceMs: 1000, minSpeechMs: 200, maxUtteranceMs: 500 });
  vad2.reset(); vad2.push(0.5, 0);
  assert.equal(vad2.push(0.5, 600), true);     // hard cap -> never records forever
});

test('safe settings defaults (mic off, hands-free off, no raw-audio retention)', () => {
  const d = DEFAULT_COPILOT_VOICE_SETTINGS;
  assert.equal(d.voiceEnabled, false);
  assert.equal(d.handsFree, false);
  assert.equal(d.autoPlayReplies, false);
  assert.equal(d.retainRawAudio, false);
  assert.equal(d.pushToTalk, true);
  assert.equal(normalizeVoiceSettings({ retainRawAudio: true as unknown as boolean, speakingRate: 9 }).speakingRate, 2);
  assert.equal(normalizeVoiceSettings({ handsFree: true }).retainRawAudio, false);
});

// ---- source-boundary safety guards ----
function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) { if (existsSync(resolve(dir, 'package.json'))) return dir; dir = dirname(dir); }
  throw new Error('repo root not found');
}
const RT = resolve(repoRoot(), 'app/ui/modules/copilot/voice/runtime');
const rtFiles = readdirSync(RT).filter((f) => f.endsWith('.ts'));
function strip(s: string): string {
  return s.replace(/\/\*[\s\S]*?\*\//g, ' ').split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}

test('audio APIs are confined to audioAdapters.ts (controller/vad/settings stay pure)', () => {
  const AUDIO = ['getUserMedia', 'MediaRecorder', 'speechSynthesis', 'SpeechSynthesisUtterance', 'new Audio(', 'createObjectURL'];
  for (const f of rtFiles) {
    const code = strip(readFileSync(resolve(RT, f), 'utf8'));
    if (f === 'audioAdapters.ts') continue;    // the single permitted audio boundary
    for (const api of AUDIO) assert.equal(code.includes(api), false, `${f} must not touch audio API ${api}`);
  }
});

test('voice runtime executes NO business action (voice is input transport only)', () => {
  for (const f of rtFiles) {
    const code = strip(readFileSync(resolve(RT, f), 'utf8'));
    for (const forbidden of ['window.daman', 'createSale', 'checkout', 'sendMessage', 'addProductMedia', 'cashbox', 'adjustLoyalty']) {
      assert.equal(code.includes(forbidden), false, `${f} must not execute business action: ${forbidden}`);
    }
  }
});
