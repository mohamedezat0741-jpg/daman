import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// PHASE 50A regression guard: locks the DISABLED, role-gated, boundary-wrapped local-STT IPC contract.
//
// Contract: DamanBridge.transcribeLocalAudio -> Promise<QueryResult<SttTranscribeResult>>.
// The main handler is registered with withSessionBoundary, which AUTO-WRAPS the handler's raw return
// value into { ok: true, data: <return> } (and { ok: false, error, code } on throw). Therefore the
// handler returns a RAW SttTranscribeResult (via transcribeLocalAudioStub) and must NOT build an inline
// QueryResult itself. The stub validates the request shape, then delegates the terminal (valid-request)
// decision to the disabled local STT adapter (createLocalSttEngine), which stays STT_ENGINE_MISSING;
// it never performs real STT. Source-content checks only — imports no production module, never runs STT.

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    if (existsSync(resolve(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  throw new Error('repo root (package.json) not found from STT guard test');
}

const ROOT = repoRoot();
const handlerSrc = readFileSync(resolve(ROOT, 'app/electron/ipc/handlers/register-assistant.ts'), 'utf8');
const preloadSrc = readFileSync(resolve(ROOT, 'app/electron/preload.cts'), 'utf8');

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

function stripComments(src: string): string {
  const noBlock = src.replace(/\/\*[\s\S]*?\*\//g, ' ');
  return noBlock
    .split('\n')
    .map((line) => {
      const idx = line.indexOf('//');
      return idx >= 0 ? line.slice(0, idx) : line;
    })
    .join('\n');
}

// Matches the STT registration whether single-line or split across lines (ipcMain.handle( \n 'channel').
const STT_HANDLE_RE = /ipcMain\.handle\(\s*['"]assistant\.transcribeLocalAudio['"]/;

function countSttHandle(src: string): number {
  return (src.match(/ipcMain\.handle\(\s*['"]assistant\.transcribeLocalAudio['"]/g) || []).length;
}

// The STT handler block only: from its ipcMain.handle to the next ipcMain.handle.
function sttHandlerBlock(src: string): string {
  const m = STT_HANDLE_RE.exec(src);
  assert.ok(m, 'STT ipcMain.handle registration not found in register-assistant.ts');
  const start = m.index;
  const next = src.indexOf('ipcMain.handle(', start + m[0].length);
  return next >= 0 ? src.slice(start, next) : src.slice(start);
}

// The disabled STT helper region: the transcribeLocalAudioStub function up to normalizeChannel.
function sttHelperRegion(src: string): string {
  const start = src.indexOf('function transcribeLocalAudioStub');
  assert.notEqual(start, -1, 'transcribeLocalAudioStub helper not found in register-assistant.ts');
  const end = src.indexOf('function normalizeChannel', start);
  return end >= 0 ? src.slice(start, end) : src.slice(start);
}

test('preload exposes exactly one disabled STT ipcRenderer.invoke', () => {
  assert.equal(count(preloadSrc, "ipcRenderer.invoke('assistant.transcribeLocalAudio'"), 1);
});

test('register-assistant registers exactly one disabled STT ipcMain.handle', () => {
  assert.equal(countSttHandle(handlerSrc), 1);
});

test('STT handler is role-gated (withSessionBoundary + assertIpcRole) and delegates to the stub', () => {
  const block = sttHandlerBlock(handlerSrc);
  assert.match(block, /withSessionBoundary\(/, 'handler must be wrapped in withSessionBoundary');
  assert.match(
    block,
    /assertIpcRole\(session,\s*\['owner',\s*'admin',\s*'manager',\s*'viewer'\]\)/,
    "handler must role-gate via assertIpcRole(session, ['owner','admin','manager','viewer'])",
  );
  assert.match(block, /return\s+transcribeLocalAudioStub\(input\)/, 'handler must delegate to transcribeLocalAudioStub(input)');
  // Boundary wraps the raw result; the handler must NOT build an inline QueryResult itself.
  assert.doesNotMatch(block, /data:\s*\{/, 'handler block must not inline a QueryResult data wrapper (the boundary wraps)');
});

test('STT helper + limit constants exist (boundary-wrapped raw SttTranscribeResult design)', () => {
  assert.match(handlerSrc, /function transcribeLocalAudioStub\(/, 'transcribeLocalAudioStub helper missing');
  assert.match(handlerSrc, /STT_ALLOWED_MIME_TYPES/, 'STT_ALLOWED_MIME_TYPES missing');
  assert.match(handlerSrc, /STT_MAX_DURATION_MS/, 'STT_MAX_DURATION_MS missing');
  assert.match(handlerSrc, /STT_MAX_SIZE_BYTES/, 'STT_MAX_SIZE_BYTES missing');
});

test('STT helper validates shape and delegates the terminal decision to the disabled adapter', () => {
  // Phase 74: the handler keeps granular shape validation; the TERMINAL (shape-valid) decision is
  // delegated to the local STT adapter, which is disabled by default (config.enabled=false) and gated
  // by RUNTIME_TRANSPORT_READY=false, so the disabled response (STT_ENGINE_MISSING) now originates in
  // the adapter (asserted by the runtime-readiness guard), not as a literal in this stub.
  const helper = sttHelperRegion(handlerSrc);
  const required = [
    'assistant_voice_buffer',
    'STT_PERMISSION_DENIED',
    'STT_UNSUPPORTED_MIME',
    'STT_EMPTY_AUDIO',
    'STT_AUDIO_TOO_LARGE',
    'STT_AUDIO_TOO_LONG',
  ];
  for (const token of required) {
    assert.ok(helper.includes(token), `validation token missing from STT helper: ${token}`);
  }
  // The terminal valid-request path delegates to the disabled adapter (no literal STT result here).
  assert.match(helper, /return\s+createLocalSttEngine\(\)\.transcribe\(/, 'a valid request must delegate to the disabled adapter');
});

test('handler imports the local STT adapter (value import) for the terminal decision', () => {
  assert.match(
    handlerSrc,
    /import\s+\{\s*createLocalSttEngine\s*\}\s+from\s+'[^']*local-stt-engine\.js'/,
    'handler must import createLocalSttEngine from the local STT adapter',
  );
});

test('STT handler + helper code has no dangerous runtime APIs (comments excluded)', () => {
  const code = stripComments(sttHandlerBlock(handlerSrc) + '\n' + sttHelperRegion(handlerSrc));
  const dangerous = [
    'spawn', 'execFile', 'child_process', 'ffmpeg',
    'writeFile', 'readFile', 'unlink', 'mkdtemp', 'createReadStream',
    'fetch(', 'FormData', 'SpeechRecognition', 'webkitSpeechRecognition',
    'Whisper', 'whisper.cpp',
  ];
  for (const api of dangerous) {
    assert.equal(code.includes(api), false, `dangerous API in STT handler/helper code: ${api}`);
  }
});
