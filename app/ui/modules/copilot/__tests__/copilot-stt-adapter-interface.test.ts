import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCopilotDisabledSttAdapter } from '../voice/copilotDisabledSttAdapter';

// Phase 117I guard: STT adapter is interface/contract + a DISABLED mock only. No real STT, no audio, no
// provider, no backend. Functional + source-content checks.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-stt-adapter-interface guard');
}
const ROOT = repoRoot();
const BASE = 'app/ui/modules/copilot/voice';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const types = read(`${BASE}/copilotSttAdapter.types.ts`);
const adapter = read(`${BASE}/copilotDisabledSttAdapter.ts`);
const FILES = ['copilotSttAdapter.types.ts', 'copilotDisabledSttAdapter.ts', 'index.ts'];
const allCode = FILES.map((f) => stripTsComments(read(`${BASE}/${f}`))).join('\n');

test('adapter interface + result/status/input types exist', () => {
  assert.match(types, /export interface CopilotSttAdapter\b/);
  assert.match(types, /export interface CopilotSttProviderStatus\b/);
  assert.match(types, /export interface CopilotSttInput\b/);
  assert.match(types, /export interface CopilotSttResult\b/);
});

test('all error codes declared', () => {
  for (const code of ['STT_DISABLED', 'STT_PROVIDER_NOT_CONFIGURED', 'AUDIO_NOT_ACCEPTED_IN_THIS_PHASE', 'TRANSCRIPTION_FAILED']) {
    assert.ok(types.includes(`'${code}'`), `error code missing: ${code}`);
  }
});

test('disabled adapter status reports not enabled / provider disabled / local_only', () => {
  const status = createCopilotDisabledSttAdapter().getStatus();
  assert.equal(status.enabled, false);
  assert.equal(status.provider, 'disabled');
  assert.equal(status.privacyMode, 'local_only');
  assert.equal(status.supportsArabic, false);
  assert.equal(status.supportsEgyptianDialect, false);
  assert.ok(typeof status.reason === 'string' && status.reason.length > 0);
});

test('manual_transcript passes text through (not STT)', async () => {
  const result = await createCopilotDisabledSttAdapter().transcribe({ source: 'manual_transcript', text: 'حلل المخزون' });
  assert.equal(result.ok, true);
  assert.equal(result.transcript, 'حلل المخزون');
  assert.equal(result.provider, 'disabled');
  assert.equal(result.isFinal, true);
  assert.equal(result.confidence, 1);
});

test('future_audio_blob is rejected; empty manual text is disabled', async () => {
  const a = await createCopilotDisabledSttAdapter().transcribe({ source: 'future_audio_blob' });
  assert.equal(a.ok, false);
  assert.equal(a.errorCode, 'AUDIO_NOT_ACCEPTED_IN_THIS_PHASE');
  assert.equal(a.provider, 'disabled');
  assert.equal(a.isFinal, false);
  const b = await createCopilotDisabledSttAdapter().transcribe({ source: 'manual_transcript', text: '   ' });
  assert.equal(b.ok, false);
  assert.equal(b.errorCode, 'STT_DISABLED');
});

test('NO mic / STT engine / audio / provider / backend in the voice adapter', () => {
  for (const api of ['navigator.permissions', 'navigator.mediaDevices', 'getUserMedia', 'SpeechRecognition', 'webkitSpeechRecognition', 'MediaRecorder', 'AudioContext', 'speechSynthesis', 'new Audio(']) {
    assert.equal(allCode.includes(api), false, `forbidden audio/STT API present: ${api}`);
  }
  assert.doesNotMatch(allCode, /createLocalSttEngine|local-stt-engine|assistant\.transcribeLocalAudio|transcribeLocalAudioStub/);
  assert.doesNotMatch(allCode, /child_process|node:child_process|node:fs|fs\/promises|mkdtemp|writeFile/);
  assert.doesNotMatch(allCode, /window\.daman|ipcRenderer|from '[^']*app\/server|from '[^']*app\/electron|@shared\//);
  assert.doesNotMatch(allCode, /\bfetch\s*\(|axios|openai|anthropic|gemini|ollama/i);
  assert.doesNotMatch(allCode, /useEffect|setInterval|setTimeout/);
});
