import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SttTranscribeRequest } from '../../../../shared/types/ipc';
import { createLocalSttEngine, isLocalSttRuntimeEnabled, validateRuntimeConfig, buildWhisperArgs } from '../../../../server/services/assistant/local-stt-engine';
import { DEFAULT_STT_RUNTIME_CONFIG, type SttRuntimeConfig } from '../../../../shared/config/stt-runtime-config';

// Phase 117K: GATED local STT runtime contract. Proves the runtime is DISABLED by default and reachable
// only when explicitly configured (enabled + binary + model), WITHOUT ever running whisper. Functional gate
// checks + source-content security checks. No mic, no audio, no network, no Copilot UI wiring.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from stt-gated-runtime-contract guard');
}
const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
function stripComments(src: string): string {
  const noBlock = src.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock.split('\n').map((l) => { const i = l.indexOf('//'); return i >= 0 ? l.slice(0, i) : l; }).join('\n');
}
const adapterSrc = read('app/server/services/assistant/local-stt-engine.ts');
const adapterCode = stripComments(adapterSrc);
const voicePanelSrc = read('app/ui/modules/copilot/CopilotVoicePanel.tsx');
const registrySrc = read('app/ui/modules/copilot/voice/copilotSttProviderRegistry.ts');

const ABS_BIN = process.platform === 'win32' ? 'C:\\fake\\whisper.exe' : '/opt/fake/whisper';
const ABS_MODEL = process.platform === 'win32' ? 'C:\\fake\\model.bin' : '/opt/fake/model.bin';

function makeRequest(bytes: Uint8Array): SttTranscribeRequest {
  return { audioBytes: bytes, mimeType: 'audio/wav', durationMs: 1000, sizeBytes: bytes.byteLength, source: 'assistant_voice_buffer', requestId: 'r1', createdAt: '2026-01-01T00:00:00Z' } as SttTranscribeRequest;
}

test('default config: disabled, no spawn (STT_ENGINE_MISSING)', async () => {
  assert.equal(DEFAULT_STT_RUNTIME_CONFIG.enabled, false);
  assert.equal(isLocalSttRuntimeEnabled(DEFAULT_STT_RUNTIME_CONFIG), false);
  const engine = createLocalSttEngine();
  assert.equal(engine.isEnabled(), false);
  const r = await engine.transcribe(makeRequest(new Uint8Array([1, 2, 3])));
  assert.equal(r.ok, false);
  assert.equal(r.errorCode, 'STT_ENGINE_MISSING');
});

test('enabled but missing binary: blocked, no spawn', async () => {
  const config: SttRuntimeConfig = { ...DEFAULT_STT_RUNTIME_CONFIG, enabled: true };
  assert.equal(isLocalSttRuntimeEnabled(config), false);
  const r = await createLocalSttEngine(config).transcribe(makeRequest(new Uint8Array([1, 2, 3])));
  assert.equal(r.ok, false);
  assert.equal(r.errorCode, 'STT_ENGINE_MISSING');
});

test('enabled + binary but missing model: blocked, no spawn', async () => {
  const config: SttRuntimeConfig = { ...DEFAULT_STT_RUNTIME_CONFIG, enabled: true, whisperBinaryPath: ABS_BIN };
  assert.equal(isLocalSttRuntimeEnabled(config), false);
  const r = await createLocalSttEngine(config).transcribe(makeRequest(new Uint8Array([1, 2, 3])));
  assert.equal(r.ok, false);
  assert.equal(r.errorCode, 'STT_MODEL_MISSING');
});

test('fully configured: gate is reachable (logic only, whisper NOT run)', () => {
  const config: SttRuntimeConfig = { ...DEFAULT_STT_RUNTIME_CONFIG, enabled: true, whisperBinaryPath: ABS_BIN, modelPath: ABS_MODEL };
  const v = validateRuntimeConfig(config);
  assert.equal(v.enabled, true);
  assert.equal(v.binaryOk, true);
  assert.equal(v.modelOk, true);
  assert.equal(isLocalSttRuntimeEnabled(config), true);
  // argv array — no shell string, model + audio path passed as discrete args.
  const args = buildWhisperArgs(config, '/tmp/a.wav');
  assert.ok(Array.isArray(args));
  assert.ok(args.includes(ABS_MODEL) && args.includes('/tmp/a.wav'));
});

test('execFile is argv-based, shell:false, dynamic imports only (no static child_process/fs)', () => {
  assert.doesNotMatch(adapterSrc, /^import[^\n]*child_process/m, 'no static child_process import');
  assert.doesNotMatch(adapterSrc, /^import\s[^\n]*from\s+'(node:)?fs(\/promises)?'/m, 'no static fs import');
  assert.match(adapterSrc, /await import\('node:child_process'\)/, 'child_process via dynamic import');
  assert.match(adapterSrc, /await import\('node:fs\/promises'\)/, 'fs/promises via dynamic import');
  assert.match(adapterSrc, /execFile\(\s*config\.whisperBinaryPath,\s*args,/, 'execFile must use an argv array');
  assert.match(adapterSrc, /shell:\s*false/, 'execFile must run with shell:false');
  assert.doesNotMatch(adapterSrc, /shell:\s*true/, 'no shell:true');
  assert.doesNotMatch(adapterCode, /\bexec\(|\bspawn\(/, 'no exec()/spawn() shell APIs');
});

test('temp audio: mkdtemp + writeFile 0o600 + rm recursive/force in finally; no network/download/persistence', () => {
  assert.match(adapterSrc, /mkdtemp\(/);
  assert.match(adapterSrc, /writeFile\([\s\S]*mode:\s*0o600/);
  assert.match(adapterSrc, /finally\s*\{[\s\S]*rm\([\s\S]*recursive:\s*true[\s\S]*force:\s*true/);
  for (const api of ['fetch(', 'FormData', 'axios', 'download', 'createReadStream', 'readFile(']) {
    assert.equal(adapterCode.includes(api), false, `adapter must not use: ${api}`);
  }
  for (const sdk of ['openai', 'anthropic', 'gemini', 'ollama', 'whisper-node', '@xenova', 'vosk']) {
    assert.equal(adapterCode.toLowerCase().includes(sdk), false, `adapter must not import provider SDK: ${sdk}`);
  }
});

test('Copilot stays disconnected from real STT', () => {
  for (const token of ['assistant.transcribeLocalAudio', 'createLocalSttEngine', 'transcribeWithLocalRuntime', 'local-stt-engine']) {
    assert.equal(voicePanelSrc.includes(token), false, `Copilot voice panel must not reference: ${token}`);
  }
  assert.match(registrySrc, /id:\s*'local_whisper'[\s\S]*availableInThisPhase:\s*false/, 'local_whisper must stay unavailable in Copilot');
});
