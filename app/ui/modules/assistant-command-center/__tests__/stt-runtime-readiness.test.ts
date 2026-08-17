import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// PHASE 71: runtime-readiness guards for the SECURITY-GATED, still-disabled local STT stack. The temp WAV
// artifact helper is now WIRED into the gated runtime wrapper (transcribeWithLocalRuntime) only — but the
// runtime stays unreachable (RUNTIME_TRANSPORT_READY=false, config.enabled=false) and no production path
// calls it.
//
// Locks:
//   - config disabled by default,
//   - execFile gated (dynamic child_process import, argv array, shell:false) and behind the enabled gate,
//   - the public transcribe() path never spawns and never touches the runtime/temp helper,
//   - the temp helper is guarded (fs/promises dynamic import, mkdtemp, writeFile 0o600, rm in finally) and
//     is wired ONLY into the gated runtime wrapper,
//   - no read-back/streaming/network/decode/playback APIs,
//   - the IPC handler stays role-gated and the UI binding stays boundary-wrapped + placeholder-only.
// Source-content checks only: imports no production module, never executes STT, runs no mic/audio.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from STT runtime-readiness guard');
}

const ROOT = repoRoot();
const read = (p: string): string => readFileSync(resolve(ROOT, p), 'utf8');
const configSrc = read('app/shared/config/stt-runtime-config.ts');
const adapterSrc = read('app/server/services/assistant/local-stt-engine.ts');
const handlerSrc = read('app/electron/ipc/handlers/register-assistant.ts');
const panelSrc = read('app/ui/modules/assistant-command-center/components/IntelligentAssistantPanel.tsx');

function stripComments(src: string): string {
  const noBlock = src.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock
    .split('\n')
    .map((line) => {
      const i = line.indexOf('//');
      return i >= 0 ? line.slice(0, i) : line;
    })
    .join('\n');
}

function sliceFrom(src: string, startMarker: string, endMarker: string): string {
  const s = src.indexOf(startMarker);
  assert.notEqual(s, -1, `marker not found: ${startMarker}`);
  const e = src.indexOf(endMarker, s + startMarker.length);
  return e >= 0 ? src.slice(s, e) : src.slice(s);
}

// Source regions (function declarations are stable slice anchors).
const FACTORY_REGION = () => stripComments(sliceFrom(adapterSrc, 'export function createLocalSttEngine', 'export async function transcribeWithLocalRuntime'));
const RUNTIME_REGION = () => stripComments(sliceFrom(adapterSrc, 'export async function transcribeWithLocalRuntime', 'async function runWhisperOnFile'));
const HELPER_REGION = () => sliceFrom(adapterSrc, 'export async function withTempAudioArtifact', 'ZZZ_NO_SUCH_END_MARKER');

test('STT runtime config is disabled by default and has no runtime', () => {
  assert.match(configSrc, /enabled:\s*false/, 'DEFAULT_STT_RUNTIME_CONFIG.enabled must be false');
  const code = stripComments(configSrc);
  for (const api of ['spawn', 'execFile', 'child_process', 'ffmpeg', 'writeFile', 'readFile', 'fetch(', 'FormData', 'download', "from 'fs'", "from 'child_process'"]) {
    assert.equal(code.includes(api), false, `config must not reference runtime API/import: ${api}`);
  }
});

test('STT engine adapter keeps the runtime security-gated and unreachable while disabled', () => {
  // Phase 117K: transport is implemented (RUNTIME_TRANSPORT_READY=true); the master kill-switch is now
  // config.enabled. The gate must require enabled AND a binary path AND a model path, so a default install
  // (config.enabled=false) stays unreachable and never spawns.
  assert.match(adapterSrc, /RUNTIME_TRANSPORT_READY\s*=\s*true/, 'RUNTIME_TRANSPORT_READY is implemented (true) in Phase 117K');
  assert.match(adapterSrc, /return\s+RUNTIME_TRANSPORT_READY\s*&&\s*v\.enabled\s*&&\s*v\.binaryOk\s*&&\s*v\.modelOk/, 'isLocalSttRuntimeEnabled must require enabled + binary + model');
  const gateIdx = adapterSrc.indexOf('isLocalSttRuntimeEnabled');
  const execIdx = adapterSrc.indexOf('execFile(');
  assert.notEqual(gateIdx, -1, 'isLocalSttRuntimeEnabled gate must exist');
  assert.notEqual(execIdx, -1, 'gated execFile wrapper must exist');
  assert.ok(gateIdx < execIdx, 'the enabled gate must appear before execFile');
  assert.doesNotMatch(adapterSrc, /^import[^\n]*child_process/m, 'no static child_process import allowed');
  assert.match(adapterSrc, /await import\('node:child_process'\)/, 'child_process must be a gated dynamic import');
  assert.match(adapterSrc, /execFile\(\s*config\.whisperBinaryPath,\s*args,/, 'execFile must use an argv array (no shell string)');
  assert.match(adapterSrc, /shell:\s*false/, 'execFile must run with shell:false');
  assert.doesNotMatch(adapterSrc, /shell:\s*true/, 'execFile must not use a shell');
  assert.match(adapterSrc, /errorCode:\s*'STT_ENGINE_MISSING'/, 'adapter keeps the STT_ENGINE_MISSING disabled result');
});

test('STT public transcribe() never spawns directly; reaches the runtime only behind the enabled gate', () => {
  const factory = FACTORY_REGION();
  // The public path NEVER references execFile / child_process / the temp helper directly — those stay in
  // runWhisperOnFile / withTempAudioArtifact (outside this region).
  assert.doesNotMatch(factory, /execFile/, 'transcribe() must not reference execFile');
  assert.doesNotMatch(factory, /child_process/, 'transcribe() must not load child_process');
  assert.doesNotMatch(factory, /withTempAudioArtifact\(/, 'transcribe() must not call the temp helper directly');
  // Phase 117K: transcribe() MAY delegate to the gated runtime, but ONLY after the enabled gate.
  const enabledGateIdx = factory.indexOf('!v.enabled');
  const runtimeCallIdx = factory.indexOf('transcribeWithLocalRuntime(');
  assert.notEqual(enabledGateIdx, -1, 'transcribe() must check the enabled gate (!v.enabled)');
  assert.notEqual(runtimeCallIdx, -1, 'transcribe() must delegate to the gated runtime when fully configured');
  assert.ok(enabledGateIdx < runtimeCallIdx, 'the enabled gate must appear before the runtime delegation');
});

test('temp audio artifact helper is guarded and always cleans up', () => {
  const helper = HELPER_REGION();
  assert.doesNotMatch(adapterSrc, /^import\s[^\n]*from\s+'(node:)?fs(\/promises)?'/m, 'no static fs import allowed');
  assert.match(helper, /await import\('node:fs\/promises'\)/, 'fs/promises must be a dynamic import');
  assert.match(helper, /mkdtemp\(/, 'must create a randomized temp dir via mkdtemp');
  assert.match(helper, /writeFile\(/, 'must write the artifact via writeFile');
  assert.match(helper, /mode:\s*0o600/, 'artifact must be written with mode 0o600');
  assert.match(helper, /finally\s*\{[\s\S]*rm\([\s\S]*recursive:\s*true[\s\S]*force:\s*true/, 'must rm the temp dir (recursive, force) in a finally block');
  const helperCode = stripComments(helper);
  for (const api of ['readFile', 'createReadStream', 'createWriteStream']) {
    assert.equal(helperCode.includes(api), false, `temp helper must not use: ${api}`);
  }
});

test('temp helper is wired ONLY into the gated runtime wrapper (not the public path)', () => {
  // The gated runtime wrapper IS the single internal consumer of the temp helper.
  assert.match(RUNTIME_REGION(), /withTempAudioArtifact\(/, 'transcribeWithLocalRuntime must use the temp helper');
  // The public transcribe() region must NOT (already asserted above, re-asserted here for intent).
  assert.doesNotMatch(FACTORY_REGION(), /withTempAudioArtifact\(/, 'public transcribe() must not use the temp helper');
});

test('STT adapter uses no read-back / streaming / network / decode / playback APIs', () => {
  const code = stripComments(adapterSrc);
  for (const api of ['readFile', 'createReadStream', 'createWriteStream', 'ffmpeg', 'FormData', 'fetch(', 'SpeechRecognition', 'webkitSpeechRecognition', 'createObjectURL', '.play(', 'new Audio(']) {
    assert.equal(code.includes(api), false, `adapter must not use forbidden API: ${api}`);
  }
});

test('STT IPC handler stays role-gated (withSessionBoundary + assertIpcRole)', () => {
  const s = handlerSrc.search(/ipcMain\.handle\(\s*['"]assistant\.transcribeLocalAudio['"]/);
  assert.notEqual(s, -1, 'STT handler registration not found');
  const next = handlerSrc.indexOf('ipcMain.handle(', s + 20);
  const block = next >= 0 ? handlerSrc.slice(s, next) : handlerSrc.slice(s);
  assert.match(block, /withSessionBoundary\(/, 'handler must use withSessionBoundary');
  assert.match(
    block,
    /assertIpcRole\(session,\s*\['owner',\s*'admin',\s*'manager',\s*'viewer'\]\)/,
    'handler must role-gate via assertIpcRole',
  );
});

test('STT UI manual binding sends the real in-memory recording, boundary-wrapped, no forbidden APIs', () => {
  const fn = sliceFrom(panelSrc, 'const transcribeRecordingManually', '\n  const ');
  assert.match(fn, /window\.daman\.transcribeLocalAudio\(/, 'manual binding must call the bridge');
  assert.match(fn, /result\.ok/, 'must check the outer result.ok');
  assert.match(fn, /result\.data\b/, 'must inspect the boundary-wrapped result.data');
  assert.match(fn, /data\.errorCode/, 'must read data.errorCode (not result.code only)');
  // Real in-memory buffer: Blob(audioChunksRef) -> arrayBuffer -> Uint8Array.
  assert.match(fn, /new Blob\(audioChunksRef\.current/, 'must build a Blob from the in-memory chunks');
  assert.match(fn, /\.arrayBuffer\(\)/, 'must read bytes via Blob.arrayBuffer()');
  assert.match(fn, /new Uint8Array\(arrayBuffer\)/, 'must pass audioBytes as a Uint8Array of the real buffer');
  // Size + duration guards.
  assert.match(fn, /8000000/, 'must size-guard against the 8MB limit');
  assert.match(fn, /60000/, 'must duration-guard against the 60s limit');
  const code = stripComments(fn);
  for (const api of ['createObjectURL', '.play(', 'new Audio(', 'FormData', 'fetch(', 'aiGenerate', 'localStorage', 'indexedDB', 'download', 'SpeechRecognition']) {
    assert.equal(code.includes(api), false, `manual STT binding must not use: ${api}`);
  }
});

test('STT UI manual binding is manual-only (no auto-call on recording stop / no effect)', () => {
  const refs = (panelSrc.match(/transcribeRecordingManually/g) || []).length;
  assert.ok(refs <= 2, `transcribeRecordingManually referenced ${refs}x — expected a definition + a single onClick only`);
  assert.doesNotMatch(panelSrc, /useEffect\([\s\S]{0,400}transcribeRecordingManually/, 'must not be auto-called from a useEffect');
  const stopFn = sliceFrom(panelSrc, 'const stopRecordingPreviewOnly', '\n  const ');
  assert.doesNotMatch(stopFn, /transcribeRecordingManually/, 'recording-stop must not trigger STT');
});

test('STT UI copy is honest: local-only, no absolute "audio is not sent" claim', () => {
  assert.equal(panelSrc.includes('لا يُرسل الصوت'), false, 'must not keep the absolute "audio is not sent" copy');
  assert.match(panelSrc, /محليًا/, 'copy must state the recording is passed locally');
});

test('STT UI clears the recording buffer + tracked duration on clear', () => {
  const clearFn = sliceFrom(panelSrc, 'const clearRecordingBuffer', '\n  const ');
  assert.match(clearFn, /audioChunksRef\.current = \[\]/, 'clear must empty the in-memory chunks');
  assert.match(clearFn, /recordedDurationMsRef\.current = 0/, 'clear must reset the tracked duration');
});

test('Phase 80: STT success path routes the transcript to review state only (no AI/send/assistantInput)', () => {
  const fn = stripComments(sliceFrom(panelSrc, 'const transcribeRecordingManually', '\n  const '));
  assert.match(fn, /setTranscriptDraft\(/, 'STT success must set the transcript review draft');
  assert.match(fn, /setTranscriptReviewVisible\(true\)/, 'STT success must open the review box');
  for (const api of ['aiGenerateAssistantDraft', 'aiDraftMutation', 'sendMessage', 'setAssistantInput']) {
    assert.equal(fn.includes(api), false, `STT success path must not use: ${api}`);
  }
});

test('Phase 80: transcript reaches the message box ONLY via explicit useTranscriptInMessage', () => {
  const useFn = stripComments(sliceFrom(panelSrc, 'const useTranscriptInMessage', '\n  const '));
  assert.match(useFn, /setAssistantInput\(transcriptDraft\)/, 'useTranscriptInMessage must copy the draft into the message box');
  for (const api of ['aiGenerateAssistantDraft', 'aiDraftMutation', 'sendMessage']) {
    assert.equal(useFn.includes(api), false, `transcript promotion must not call AI/send: ${api}`);
  }
});

test('Phase 80: clearTranscriptReview clears all transcript review state', () => {
  const clearFn = sliceFrom(panelSrc, 'const clearTranscriptReview', '\n  const ');
  for (const setter of ["setTranscriptDraft('')", 'setTranscriptReviewVisible(false)', 'setTranscriptSource(null)', 'setTranscriptError(null)', 'setTranscriptReady(false)']) {
    assert.ok(clearFn.includes(setter), `clearTranscriptReview must call ${setter}`);
  }
});

test('Phase 80: audio-clearing paths also clear the transcript (clear/disarm/unmount)', () => {
  const clearBuf = sliceFrom(panelSrc, 'const clearRecordingBuffer', '\n  const ');
  assert.match(clearBuf, /clearTranscriptReview\(\)/, 'clearRecordingBuffer must clear the transcript');
  const stopPreview = sliceFrom(panelSrc, 'const stopMicPreview', '\n  const ');
  assert.match(stopPreview, /clearTranscriptReview\(\)/, 'stopMicPreview/disarm must clear the transcript');
  assert.match(panelSrc, /return \(\) => \{[\s\S]*clearTranscriptReview\(\)/, 'unmount cleanup must clear the transcript');
});

test('Phase 80: transcript review path has no persistence / network / playback', () => {
  // The whole STT/transcript surface (manual call + transcript helpers) stays free of these APIs.
  const region = stripComments(sliceFrom(panelSrc, 'const clearTranscriptReview', '\n  const handleArmMicPermission'));
  for (const api of ['localStorage', 'indexedDB', 'fetch(', 'FormData', 'createObjectURL', '.play(', 'new Audio(', 'download']) {
    assert.equal(region.includes(api), false, `transcript/STT surface must not use: ${api}`);
  }
});
