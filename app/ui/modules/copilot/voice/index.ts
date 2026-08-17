// Phase 117I: DAMAN Copilot voice adapter barrel — interface contract + disabled adapter only.
export type {
  CopilotSttAdapter,
  CopilotSttProviderStatus,
  CopilotSttInput,
  CopilotSttResult,
  CopilotSttProvider,
  CopilotSttPrivacyMode,
  CopilotSttLanguageHint,
  CopilotSttErrorCode,
} from './copilotSttAdapter.types';
export { createCopilotDisabledSttAdapter, copilotDisabledSttAdapter } from './copilotDisabledSttAdapter';
export {
  type CopilotSttProviderConfig,
  DEFAULT_COPILOT_STT_PROVIDER_CONFIG,
  getDefaultCopilotSttProviderConfig,
  getCopilotSelectedProvider,
} from './copilotSttProviderConfig';
export {
  type CopilotSttProviderMeta,
  type CopilotSttRiskLevel,
  type CopilotSttRecommendation,
  type CopilotSttArabicSupport,
  getCopilotSttProviderRegistry,
  getCopilotSttProviderMeta,
  isCopilotSttProviderUsable,
  explainCopilotSttProviderBlock,
} from './copilotSttProviderRegistry';
export {
  type CopilotSttRecommendationView,
  getCopilotSttRecommendation,
  getRecommendedCopilotSttProvider,
  COPILOT_STT_PREFERENCE_ORDER,
} from './copilotSttProviderRecommendations';
export type {
  CopilotTtsAdapter,
  CopilotTtsProviderStatus,
  CopilotTtsInput,
  CopilotTtsResult,
  CopilotTtsProvider,
  CopilotTtsPrivacyMode,
  CopilotTtsLanguage,
  CopilotTtsErrorCode,
} from './copilotTtsAdapter.types';
export { createCopilotDisabledTtsAdapter, copilotDisabledTtsAdapter } from './copilotDisabledTtsAdapter';
export {
  type CopilotVoiceCommandDraft,
  type CopilotVoiceCommandSource,
  type CopilotVoiceCommandStatus,
  buildCopilotVoiceCommandDraft,
} from './copilotVoiceCommandDraft';
export { useCopilotVoiceCommandDraft } from './useCopilotVoiceCommandDraft';
export {
  type CopilotTtsProviderConfig,
  DEFAULT_COPILOT_TTS_PROVIDER_CONFIG,
  getDefaultCopilotTtsProviderConfig,
  getCopilotSelectedTtsProvider,
} from './copilotTtsProviderConfig';
export {
  type CopilotTtsProviderMeta,
  type CopilotTtsRiskLevel,
  type CopilotTtsRecommendation,
  type CopilotTtsArabicSupport,
  getCopilotTtsProviderRegistry,
  getCopilotTtsProviderMeta,
  isCopilotTtsProviderUsable,
  explainCopilotTtsProviderBlock,
} from './copilotTtsProviderRegistry';
