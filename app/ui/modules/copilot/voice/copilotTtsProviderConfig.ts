import type { CopilotTtsProvider, CopilotTtsPrivacyMode, CopilotTtsLanguage } from './copilotTtsAdapter.types';

// Phase 117L: DAMAN Copilot TTS provider CONFIG — scaffold only, DISABLED by default. No runtime, no
// provider, no audio.
export interface CopilotTtsProviderConfig {
  enabled: boolean;
  selectedProvider: CopilotTtsProvider;
  allowExternalProcessing: boolean;
  allowAudioRetention: boolean;
  language: CopilotTtsLanguage;
  voiceHint?: string;
  rate: number;
  pitch: number;
  privacyMode: CopilotTtsPrivacyMode;
}

export const DEFAULT_COPILOT_TTS_PROVIDER_CONFIG: CopilotTtsProviderConfig = {
  enabled: false,
  selectedProvider: 'disabled',
  allowExternalProcessing: false,
  allowAudioRetention: false,
  language: 'ar-EG',
  rate: 1,
  pitch: 1,
  privacyMode: 'local_only',
};

export function getDefaultCopilotTtsProviderConfig(): CopilotTtsProviderConfig {
  return { ...DEFAULT_COPILOT_TTS_PROVIDER_CONFIG };
}

export function getCopilotSelectedTtsProvider(config: CopilotTtsProviderConfig): CopilotTtsProvider {
  return config.selectedProvider;
}
