// DAMAN Copilot — voice runtime boundary (types + ports).
//
// This is the ONLY layer permitted to touch audio APIs (and only inside audioAdapters.ts). The controller,
// VAD, and settings are pure logic over injected ports, so the whole state machine is unit-tested with fakes
// (no microphone required). Voice is an INPUT TRANSPORT only: the runtime emits a FINAL transcript string and
// never calls a business service — the transcript re-enters the existing Copilot intent → permission →
// preview/approval → controlled-execution pipeline exactly like typed input.

export type VoiceRuntimeState =
  | 'idle'
  | 'listening'
  | 'transcribing'
  | 'speaking'
  | 'interrupted'
  | 'error';

export type VoiceCapability = 'unavailable' | 'disabled' | 'ready';

export interface VoiceRuntimeStatus {
  state: VoiceRuntimeState;
  muted: boolean;
  stt: VoiceCapability;
  tts: VoiceCapability;
  sttStreaming: boolean;
  ttsStreaming: boolean;
  arabicSupported: boolean;
  micDeviceAvailable: boolean;
  partialTranscript: string;
  lastFinalTranscript: string;
  lastSpokenText: string;
  errorCode: string;
}

export type PartialCb = (text: string) => void;
export type FinalCb = (text: string) => void;

/** Microphone capture port — real impl uses getUserMedia/MediaRecorder (audioAdapters.ts only). */
export interface MicCapturePort {
  isDeviceAvailable(): boolean;
  start(onError: (code: string) => void): Promise<boolean>;
  stop(): void;
  dispose(): void;
}

/** Speech-to-text port — real impl bridges to whisper / a local engine (audioAdapters.ts only). */
export interface SttEnginePort {
  capability(): VoiceCapability;
  arabicSupported(): boolean;
  streaming(): boolean;
  /** Begin recognition; partial updates never submit, only the final transcript is committed. */
  start(onPartial: PartialCb, onFinal: FinalCb, onError: (code: string) => void): void;
  cancel(): void;
}

/** Text-to-speech port — real impl uses speechSynthesis / a local voice (audioAdapters.ts only). */
export interface TtsEnginePort {
  capability(): VoiceCapability;
  arabicSupported(): boolean;
  streaming(): boolean;
  speak(text: string, opts: { volume: number; rate: number; onDone: () => void; onError: (code: string) => void }): void;
  stop(): void;
}

/** Speech-activity detection port (start/end of speech). Real impl may reuse an engine's integrated VAD. */
export interface VadPort {
  reset(): void;
  /** feed a normalized [0..1] energy sample; returns true when end-of-speech is detected. */
  push(energy: number, nowMs: number): boolean;
}

export interface VoiceRuntimeDeps {
  mic: MicCapturePort;
  stt: SttEnginePort;
  tts: TtsEnginePort;
  vad?: VadPort;
  /** called with the FINAL transcript only — the UI routes it into the existing Copilot text pipeline. */
  onFinalTranscript: FinalCb;
  onStatus?: (status: VoiceRuntimeStatus) => void;
}
