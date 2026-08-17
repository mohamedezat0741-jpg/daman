import type { CopilotTtsProvider, CopilotTtsPrivacyMode } from './copilotTtsAdapter.types';
import type { CopilotTtsProviderConfig } from './copilotTtsProviderConfig';

// Phase 117L: DAMAN Copilot TTS provider REGISTRY — metadata scaffold only. Every real provider is
// disabled and NOT available in this phase; only the 'disabled' provider is usable. No runtime, no audio,
// no network, no SDK.
export type CopilotTtsRiskLevel = 'low' | 'medium' | 'high';
export type CopilotTtsRecommendation = 'disabled_only' | 'recommended_later' | 'optional' | 'not_recommended';
export type CopilotTtsArabicSupport = 'full' | 'partial' | 'weak' | 'provider_dependent' | 'none';

export interface CopilotTtsProviderMeta {
  id: CopilotTtsProvider;
  label: string;
  enabledByDefault: boolean;
  availableInThisPhase: boolean;
  privacyMode: CopilotTtsPrivacyMode;
  supportsArabic: CopilotTtsArabicSupport;
  supportsEgyptianDialect: CopilotTtsArabicSupport;
  requiresNetwork: boolean;
  requiresLocalModel: boolean;
  usesBrowserApi: boolean;
  riskLevel: CopilotTtsRiskLevel;
  recommendation: CopilotTtsRecommendation;
  notes: string;
}

const REGISTRY: Record<CopilotTtsProvider, CopilotTtsProviderMeta> = {
  disabled: {
    id: 'disabled', label: 'معطّل', enabledByDefault: false, availableInThisPhase: true,
    privacyMode: 'local_only', supportsArabic: 'none', supportsEgyptianDialect: 'none',
    requiresNetwork: false, requiresLocalModel: false, usesBrowserApi: false,
    riskLevel: 'low', recommendation: 'disabled_only', notes: 'Default. No audio, no provider.',
  },
  browser_speech_synthesis: {
    id: 'browser_speech_synthesis', label: 'متصفح', enabledByDefault: false, availableInThisPhase: false,
    privacyMode: 'local_only', supportsArabic: 'partial', supportsEgyptianDialect: 'weak',
    requiresNetwork: false, requiresLocalModel: false, usesBrowserApi: true,
    riskLevel: 'medium', recommendation: 'optional', notes: 'Built-in voices; quality/dialect varies.',
  },
  local_tts: {
    id: 'local_tts', label: 'TTS محلي', enabledByDefault: false, availableInThisPhase: false,
    privacyMode: 'local_only', supportsArabic: 'partial', supportsEgyptianDialect: 'partial',
    requiresNetwork: false, requiresLocalModel: true, usesBrowserApi: false,
    riskLevel: 'medium', recommendation: 'recommended_later', notes: 'Offline, private; needs a local model.',
  },
  windows_voice: {
    id: 'windows_voice', label: 'صوت ويندوز', enabledByDefault: false, availableInThisPhase: false,
    privacyMode: 'local_only', supportsArabic: 'partial', supportsEgyptianDialect: 'weak',
    requiresNetwork: false, requiresLocalModel: false, usesBrowserApi: false,
    riskLevel: 'medium', recommendation: 'optional', notes: 'OS system voice; limited Arabic.',
  },
  external_api: {
    id: 'external_api', label: 'خدمة خارجية', enabledByDefault: false, availableInThisPhase: false,
    privacyMode: 'external', supportsArabic: 'full', supportsEgyptianDialect: 'provider_dependent',
    requiresNetwork: true, requiresLocalModel: false, usesBrowserApi: false,
    riskLevel: 'high', recommendation: 'optional', notes: 'Best quality; audio leaves device; opt-in only.',
  },
};

export function getCopilotTtsProviderRegistry(): CopilotTtsProviderMeta[] {
  return Object.values(REGISTRY);
}

export function getCopilotTtsProviderMeta(providerId: CopilotTtsProvider): CopilotTtsProviderMeta {
  return REGISTRY[providerId];
}

// In this phase NO real provider is usable — only 'disabled'. Even if a config flag were flipped, this
// gate keeps every real provider blocked until a separately-approved enablement phase.
export function isCopilotTtsProviderUsable(_config: CopilotTtsProviderConfig, providerId: CopilotTtsProvider): boolean {
  if (providerId !== 'disabled') return false;
  return REGISTRY[providerId].availableInThisPhase;
}

export function explainCopilotTtsProviderBlock(providerId: CopilotTtsProvider): string {
  if (providerId === 'disabled') return 'المزوّد المعطّل هو الوحيد المتاح في هذه المرحلة.';
  return `المزوّد "${providerId}" غير متاح في هذه المرحلة — الرد الصوتي معطّل حتى مرحلة تفعيل منفصلة.`;
}
