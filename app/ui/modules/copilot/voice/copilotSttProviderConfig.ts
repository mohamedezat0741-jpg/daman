import type { CopilotSttProvider, CopilotSttPrivacyMode, CopilotSttLanguageHint } from './copilotSttAdapter.types';

// Phase 117J: DAMAN Copilot STT provider CONFIG — scaffold only, DISABLED by default. No runtime, no
// provider, no audio. A future, separately-approved phase would flip these flags under control.
export interface CopilotSttProviderConfig {
  enabled: boolean;
  selectedProvider: CopilotSttProvider;
  allowExternalProcessing: boolean;
  allowAudioRetention: boolean;
  languageHint: CopilotSttLanguageHint;
  maxDurationMs: number;
  privacyMode: CopilotSttPrivacyMode;
}

export const DEFAULT_COPILOT_STT_PROVIDER_CONFIG: CopilotSttProviderConfig = {
  enabled: false,
  selectedProvider: 'disabled',
  allowExternalProcessing: false,
  allowAudioRetention: false,
  languageHint: 'ar-EG',
  maxDurationMs: 60000,
  privacyMode: 'local_only',
};

export function getDefaultCopilotSttProviderConfig(): CopilotSttProviderConfig {
  return { ...DEFAULT_COPILOT_STT_PROVIDER_CONFIG };
}

export function getCopilotSelectedProvider(config: CopilotSttProviderConfig): CopilotSttProvider {
  return config.selectedProvider;
}
