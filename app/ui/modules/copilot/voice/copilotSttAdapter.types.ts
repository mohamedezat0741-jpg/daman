// Phase 117I: DAMAN Copilot STT adapter CONTRACT — types only. This declares the shape a future STT
// provider would implement. It contains NO runtime, processes NO audio, and enables NO speech-to-text.
export type CopilotSttProvider = 'disabled' | 'local_whisper' | 'browser_web_speech' | 'external_api';
export type CopilotSttPrivacyMode = 'local_only' | 'external' | 'unknown';
export type CopilotSttLanguageHint = 'ar' | 'ar-EG' | 'auto';

export type CopilotSttErrorCode =
  | 'STT_DISABLED'
  | 'STT_PROVIDER_NOT_CONFIGURED'
  | 'AUDIO_NOT_ACCEPTED_IN_THIS_PHASE'
  | 'TRANSCRIPTION_FAILED';

export interface CopilotSttProviderStatus {
  enabled: boolean;
  provider: CopilotSttProvider;
  reason?: string;
  privacyMode: CopilotSttPrivacyMode;
  supportsArabic?: boolean;
  supportsEgyptianDialect?: boolean;
}

export interface CopilotSttInput {
  source: 'manual_transcript' | 'future_audio_blob';
  text?: string;
  /** Audio is NOT accepted in this phase — declared as never to enforce the contract at the type level. */
  audio?: never;
  languageHint?: CopilotSttLanguageHint;
}

export interface CopilotSttResult {
  ok: boolean;
  transcript?: string;
  confidence?: number;
  errorCode?: CopilotSttErrorCode;
  provider: 'disabled';
  isFinal: boolean;
}

export interface CopilotSttAdapter {
  getStatus(): CopilotSttProviderStatus;
  transcribe(input: CopilotSttInput): Promise<CopilotSttResult>;
}
