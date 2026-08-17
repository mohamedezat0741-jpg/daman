import type { SttLanguageHint } from '../types/ipc.js';

// Phase 59: local STT runtime config CONTRACT only — DISABLED by default.
//
// This module declares WHERE a future local whisper.cpp engine + model would be configured
// and the runtime limits. It contains NO runtime: it never spawns a process, never reads or
// writes a file, never downloads a model, never touches/decodes audio, never opens the network.
// `enabled: false` is the master kill-switch — while it is false the engine stays absent and the
// IPC handler keeps returning STT_ENGINE_MISSING. Nothing imports/consumes this config yet
// (config stub); a future, separately-approved phase would wire a disabled adapter to read it.
export interface SttRuntimeConfig {
  /** Master kill-switch. false => no engine; handler returns STT_ENGINE_MISSING. */
  enabled: boolean;
  /** Absolute path to a local whisper.cpp binary. Empty => engine missing. No PATH search, no download, no spawn here. */
  whisperBinaryPath: string;
  /** Absolute path to a local model file. Empty => model missing. No download, no file read here. */
  modelPath: string;
  /** Hard timeout for a future transcription process (ms). */
  timeoutMs: number;
  /** Max accepted audio duration (ms). */
  maxDurationMs: number;
  /** Max accepted audio size (bytes). */
  maxSizeBytes: number;
  /** Accepted input MIME types. */
  allowedMimeTypes: string[];
  /** Default language hint. */
  languageDefault: SttLanguageHint;
}

export const DEFAULT_STT_RUNTIME_CONFIG: SttRuntimeConfig = {
  enabled: false,
  whisperBinaryPath: '',
  modelPath: '',
  timeoutMs: 30000,
  maxDurationMs: 60000,
  maxSizeBytes: 8000000,
  allowedMimeTypes: [
    'audio/webm',
    'audio/webm;codecs=opus',
    'audio/ogg',
    'audio/wav',
    'audio/mp4',
  ],
  languageDefault: 'auto',
};
