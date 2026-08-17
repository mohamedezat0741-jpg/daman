// Phase 117L: DAMAN Copilot TTS adapter CONTRACT — types only. Declares the shape a future TTS provider
// would implement. It contains NO runtime, plays NO audio, and enables NO speech output.
export type CopilotTtsProvider = 'disabled' | 'browser_speech_synthesis' | 'local_tts' | 'windows_voice' | 'external_api';
export type CopilotTtsPrivacyMode = 'local_only' | 'external' | 'unknown';
export type CopilotTtsLanguage = 'ar' | 'ar-EG';

export type CopilotTtsErrorCode =
  | 'TTS_DISABLED'
  | 'TTS_PROVIDER_NOT_CONFIGURED'
  | 'AUDIO_OUTPUT_NOT_ACCEPTED_IN_THIS_PHASE'
  | 'TTS_FAILED';

export interface CopilotTtsProviderStatus {
  enabled: boolean;
  provider: CopilotTtsProvider;
  reason?: string;
  privacyMode: CopilotTtsPrivacyMode;
  supportsArabic?: boolean;
  supportsEgyptianDialect?: boolean;
}

export interface CopilotTtsInput {
  text: string;
  language?: CopilotTtsLanguage;
  mode: 'visual_only' | 'future_audio';
}

export interface CopilotTtsResult {
  ok: boolean;
  spoken?: boolean;
  errorCode?: CopilotTtsErrorCode;
  provider: 'disabled';
  isFinal: boolean;
}

export interface CopilotTtsAdapter {
  getStatus(): CopilotTtsProviderStatus;
  speak(input: CopilotTtsInput): Promise<CopilotTtsResult>;
  stop(): Promise<void>;
}
