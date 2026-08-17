import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDefaultCopilotSttProviderConfig } from '../voice/copilotSttProviderConfig';
import { getCopilotSttProviderRegistry, getCopilotSttProviderMeta, isCopilotSttProviderUsable, explainCopilotSttProviderBlock } from '../voice/copilotSttProviderRegistry';

// Phase 117J guard: STT provider registry + config flag scaffold. Every real provider stays DISABLED and
// unavailable; only 'disabled' is usable. No runtime, no audio, no provider, no SDK. This guard scans the
// voice/ subdirectory explicitly (module-wide copilot guards are non-recursive).

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from copilot-stt-provider-registry guard');
}
const ROOT = repoRoot();
const VOICE = 'app/ui/modules/copilot/voice';
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripTsComments(s: string): string {
  const noBlock = s.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const config = read(`${VOICE}/copilotSttProviderConfig.ts`);
// Dedicated recursive-ish scan of the voice/ subdir (module-wide guards do NOT cover it).
const voiceFiles = readdirSync(resolve(ROOT, VOICE)).filter((f) => f.endsWith('.ts'));
const allVoiceCode = voiceFiles.map((f) => stripTsComments(read(`${VOICE}/${f}`))).join('\n');

test('config shape + disabled-by-default', () => {
  assert.match(config, /export interface CopilotSttProviderConfig\b/);
  const c = getDefaultCopilotSttProviderConfig();
  assert.equal(c.enabled, false);
  assert.equal(c.selectedProvider, 'disabled');
  assert.equal(c.allowExternalProcessing, false);
  assert.equal(c.allowAudioRetention, false);
  assert.equal(c.languageHint, 'ar-EG');
  assert.equal(c.maxDurationMs, 60000);
  assert.equal(c.privacyMode, 'local_only');
});

test('registry includes all four providers', () => {
  const ids = getCopilotSttProviderRegistry().map((m) => m.id).sort();
  assert.deepEqual(ids, ['browser_web_speech', 'disabled', 'external_api', 'local_whisper']);
});

test('only disabled is available; real providers are off', () => {
  for (const id of ['local_whisper', 'browser_web_speech', 'external_api'] as const) {
    const m = getCopilotSttProviderMeta(id);
    assert.equal(m.enabledByDefault, false, `${id} enabledByDefault must be false`);
    assert.equal(m.availableInThisPhase, false, `${id} availableInThisPhase must be false`);
  }
  assert.equal(getCopilotSttProviderMeta('disabled').availableInThisPhase, true);
});

test('isCopilotSttProviderUsable: true only for disabled', () => {
  const c = getDefaultCopilotSttProviderConfig();
  assert.equal(isCopilotSttProviderUsable(c, 'disabled'), true);
  for (const id of ['local_whisper', 'browser_web_speech', 'external_api'] as const) {
    assert.equal(isCopilotSttProviderUsable(c, id), false, `${id} must not be usable`);
  }
});

test('block reasons + provider metadata', () => {
  for (const id of ['local_whisper', 'browser_web_speech', 'external_api'] as const) {
    assert.ok(explainCopilotSttProviderBlock(id).length > 0, `block reason missing: ${id}`);
  }
  const whisper = getCopilotSttProviderMeta('local_whisper');
  assert.equal(whisper.privacyMode, 'local_only');
  assert.equal(whisper.recommendation, 'recommended');
  const web = getCopilotSttProviderMeta('browser_web_speech');
  assert.ok(web.riskLevel === 'high' || web.recommendation === 'not_recommended');
  const ext = getCopilotSttProviderMeta('external_api');
  assert.equal(ext.privacyMode, 'external');
  assert.equal(ext.requiresNetwork, true);
});

test('NO mic / STT engine / audio / provider SDK / backend in voice/', () => {
  for (const api of ['navigator.permissions', 'navigator.mediaDevices', 'getUserMedia', 'SpeechRecognition', 'webkitSpeechRecognition', 'MediaRecorder', 'AudioContext', 'speechSynthesis', 'new Audio(']) {
    assert.equal(allVoiceCode.includes(api), false, `forbidden audio/STT API present: ${api}`);
  }
  assert.doesNotMatch(allVoiceCode, /createLocalSttEngine|local-stt-engine|assistant\.transcribeLocalAudio|transcribeLocalAudioStub/);
  assert.doesNotMatch(allVoiceCode, /child_process|node:child_process|node:fs|fs\/promises|mkdtemp|writeFile/);
  assert.doesNotMatch(allVoiceCode, /window\.daman|ipcRenderer|from '[^']*app\/server|from '[^']*app\/electron|@shared\//);
  assert.doesNotMatch(allVoiceCode, /\bfetch\s*\(|axios|openai|anthropic|gemini|ollama|whisper-node|@xenova|vosk/i);
  assert.doesNotMatch(allVoiceCode, /useEffect|setInterval|setTimeout/);
});
