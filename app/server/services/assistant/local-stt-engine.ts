import type { SttTranscribeRequest, SttTranscribeResult } from '../../../shared/types/ipc.js';
import { DEFAULT_STT_RUNTIME_CONFIG, type SttRuntimeConfig } from '../../../shared/config/stt-runtime-config.js';

// Phase 66 → Phase 117K: SECURITY-GATED local STT runtime — DISABLED BY DEFAULT, runnable ONLY when
// explicitly configured.
//
// Phase 117K converts this adapter from "impossible to run" to "can run only when explicitly configured":
//   - config.enabled is STILL false by default (master kill-switch) — a default install never spawns;
//   - RUNTIME_TRANSPORT_READY is now true (audio transport via withTempAudioArtifact is implemented and
//     wired), so the gate is purely config-driven: isLocalSttRuntimeEnabled() = enabled + binaryOk + modelOk;
//   - the public transcribe() checks config.enabled FIRST, then binary/model paths, then audio presence,
//     and ONLY then reaches transcribeWithLocalRuntime(); execFile lives solely in runWhisperOnFile.
// ABSENT here by design: no ffmpeg, no audio decode/transcode, no model download, no network
// (no fetch/FormData/upload), no raw-audio persistence, no read-back. child_process is loaded ONLY via a
// dynamic import inside runWhisperOnFile, and fs/promises ONLY inside the temp helper — so the disabled
// path never imports them. The IPC handler, preload, and Copilot UI are unchanged and stay disconnected.

// Phase 117K: audio transport (a secure temp WAV via withTempAudioArtifact) is implemented and wired into
// the gated runtime wrapper. The real kill-switch is config.enabled (false by default), enforced first in
// both isLocalSttRuntimeEnabled() and the public transcribe() path.
const RUNTIME_TRANSPORT_READY = true as const;

const DISABLED_RESULT: SttTranscribeResult = {
  ok: false,
  errorCode: 'STT_ENGINE_MISSING',
  errorMessage: 'Local STT engine is not implemented yet.',
};

export interface RuntimeConfigValidation {
  enabled: boolean;
  binaryOk: boolean;
  modelOk: boolean;
}

export interface LocalSttEngine {
  /** Whether a usable local engine is wired AND reachable — true only when explicitly configured (enabled + binary + model). False by default. */
  isEnabled(): boolean;
  /** Gated transcribe: returns a disabled/missing result unless explicitly configured; spawns ONLY through the security-gated runtime when all gates pass. */
  transcribe(request: SttTranscribeRequest): Promise<SttTranscribeResult>;
}

// A non-empty, absolute filesystem path (POSIX `/...` or Windows `C:\...` / `C:/...`). String-only
// check; performs NO filesystem access (does not stat/open/read the path).
function isNonEmptyAbsolutePath(value: string): boolean {
  if (!value || !value.trim()) return false;
  return /^(\/|[A-Za-z]:[\\/])/.test(value);
}

export function validateRuntimeConfig(config: SttRuntimeConfig): RuntimeConfigValidation {
  return {
    enabled: config.enabled === true,
    binaryOk: isNonEmptyAbsolutePath(config.whisperBinaryPath),
    modelOk: isNonEmptyAbsolutePath(config.modelPath),
  };
}

export function isLocalSttRuntimeEnabled(config: SttRuntimeConfig): boolean {
  const v = validateRuntimeConfig(config);
  // Even a fully-configured engine stays unreachable until audio transport is implemented in a
  // separate, approved phase (RUNTIME_TRANSPORT_READY). This is the hard gate before any execFile.
  return RUNTIME_TRANSPORT_READY && v.enabled && v.binaryOk && v.modelOk;
}

// Pure argv builder — no shell string, no execution. Used only by the guarded runtime function.
export function buildWhisperArgs(config: SttRuntimeConfig, audioFilePath: string): string[] {
  return ['-m', config.modelPath, '-f', audioFilePath, '-l', config.languageDefault, '-otxt', '-nt'];
}

export function createLocalSttEngine(
  config: SttRuntimeConfig = DEFAULT_STT_RUNTIME_CONFIG,
): LocalSttEngine {
  return {
    isEnabled(): boolean {
      return isLocalSttRuntimeEnabled(config);
    },
    async transcribe(request: SttTranscribeRequest): Promise<SttTranscribeResult> {
      // Phase 117K: security-gated. This public path NEVER references execFile/child_process directly.
      // It enforces the gates in order (enabled → binary → model → audio present); only when ALL pass does
      // it delegate to the security-gated runtime. Default config (enabled=false) returns here, no spawn.
      const v = validateRuntimeConfig(config);
      if (!v.enabled) {
        return DISABLED_RESULT; // disabled by default (master kill-switch)
      }
      if (!v.binaryOk) {
        return { ok: false, errorCode: 'STT_ENGINE_MISSING', errorMessage: 'Local STT binary path is not configured.' };
      }
      if (!v.modelOk) {
        return { ok: false, errorCode: 'STT_MODEL_MISSING', errorMessage: 'Local STT model path is not configured.' };
      }
      const sizeBytes = Number(request.sizeBytes);
      if (request.audioBytes == null || !Number.isFinite(sizeBytes) || sizeBytes <= 0) {
        return { ok: false, errorCode: 'STT_EMPTY_AUDIO', errorMessage: 'Empty audio.' };
      }
      // All gates passed: reach the security-gated local runtime (re-checks isLocalSttRuntimeEnabled and
      // ALWAYS cleans up its temp artifact in finally). execFile lives only in runWhisperOnFile.
      return await transcribeWithLocalRuntime(config, request.audioBytes);
    },
  };
}

// GUARDED runtime wrapper (Phase 117K: wired into the public transcribe() path, reachable ONLY when
// explicitly configured). It returns early (DISABLED_RESULT) unless isLocalSttRuntimeEnabled(config) is
// true — i.e. config.enabled AND a valid binary path AND a valid model path; default config (enabled=false)
// short-circuits here with no spawn. When reached it uses the guarded temp helper to materialize a temp
// WAV, runs a LOCAL binary on it, and ALWAYS cleans the temp dir (helper's finally), even on error/timeout.
export async function transcribeWithLocalRuntime(
  config: SttRuntimeConfig,
  audioBytes: ArrayBuffer | Uint8Array,
): Promise<SttTranscribeResult> {
  if (!isLocalSttRuntimeEnabled(config)) {
    return DISABLED_RESULT;
  }
  // Wire the guarded temp helper: it writes a temp WAV, hands the path to runWhisperOnFile, and ALWAYS
  // removes the temp directory in finally — even when execFile errors or times out.
  return await withTempAudioArtifact(audioBytes, (artifactPath) => runWhisperOnFile(config, artifactPath));
}

// Runs the local whisper binary on a temp artifact path. SECURITY: local binary only; argv array (NO
// shell, NO PATH search); child_process via dynamic import; hard timeout; bounded buffer; hidden window.
// It NEVER rejects — it always resolves a result — so the temp helper's finally cleanup always runs.
async function runWhisperOnFile(config: SttRuntimeConfig, artifactPath: string): Promise<SttTranscribeResult> {
  const args = buildWhisperArgs(config, artifactPath);
  const { execFile } = await import('node:child_process');
  return await new Promise<SttTranscribeResult>((resolve) => {
    execFile(
      config.whisperBinaryPath,
      args,
      { timeout: config.timeoutMs, maxBuffer: 8 * 1024 * 1024, shell: false, windowsHide: true },
      (error, stdout) => {
        if (error) {
          resolve({ ok: false, errorCode: 'STT_PROCESS_FAILED', errorMessage: 'Local STT process failed.' });
          return;
        }
        const transcript = String(stdout ?? '').trim();
        if (!transcript) {
          resolve({ ok: false, errorCode: 'STT_EMPTY_TRANSCRIPT', errorMessage: 'Empty transcript.' });
          return;
        }
        resolve({ ok: true, transcript, engine: 'whisper_cpp_local' });
      },
    );
  });
}

// Phase 69 → Phase 117K: guarded TEMP audio artifact helper — wired into transcribeWithLocalRuntime only.
//
// Writes audioBytes to a SINGLE temporary WAV file inside a FRESH randomized temp directory, hands the
// path to a callback, and ALWAYS removes that directory afterwards (success, error, timeout, or cancel).
// It is the single audio-transport building block: it is called ONLY by transcribeWithLocalRuntime (which
// itself is gated by isLocalSttRuntimeEnabled / config.enabled, false by default). It performs NO read-back
// (no readFile / createReadStream), NO streaming write
// (no createWriteStream), NO network / upload, NO ffmpeg / decode, NO playback / ObjectURL, NO shell /
// execFile. The filename is a fixed internal constant (never user-supplied); the directory is random
// (mkdtemp); the path is never retained in module/global state — it lives only inside the callback scope.
const TEMP_ARTIFACT_DIR_PREFIX = 'daman-stt-';
const TEMP_ARTIFACT_FILENAME = 'audio.wav';

function toArtifactBytes(audioBytes: ArrayBuffer | Uint8Array): Uint8Array {
  return audioBytes instanceof Uint8Array ? audioBytes : new Uint8Array(audioBytes);
}

export async function withTempAudioArtifact<T>(
  audioBytes: ArrayBuffer | Uint8Array,
  use: (artifactPath: string) => Promise<T>,
): Promise<T> {
  // fs is loaded ONLY here via a dynamic import, so the disabled/unwired path never imports it.
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  // Fresh randomized directory under the OS temp dir; the artifact lives only inside it.
  const dir = await mkdtemp(join(tmpdir(), TEMP_ARTIFACT_DIR_PREFIX));
  const artifactPath = join(dir, TEMP_ARTIFACT_FILENAME);
  try {
    // mode 0o600 where supported; single internal filename (never user input); no streaming, no read-back.
    await writeFile(artifactPath, toArtifactBytes(audioBytes), { mode: 0o600 });
    return await use(artifactPath);
  } finally {
    // ALWAYS remove the whole temp directory (artifact + folder); ignore cleanup errors.
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
