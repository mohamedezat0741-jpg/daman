import type { CopilotSttProvider, CopilotSttPrivacyMode } from './copilotSttAdapter.types';
import type { CopilotSttProviderConfig } from './copilotSttProviderConfig';

// Phase 117J: DAMAN Copilot STT provider REGISTRY — metadata scaffold only. Every real provider is
// disabled and NOT available in this phase; only the 'disabled' provider is usable. No runtime, no audio,
// no network, no SDK.
export type CopilotSttRiskLevel = 'low' | 'medium' | 'high';
export type CopilotSttRecommendation = 'recommended' | 'optional' | 'not_recommended' | 'disabled_only';
export type CopilotSttArabicSupport = 'full' | 'partial' | 'weak' | 'provider_dependent' | 'none';

export interface CopilotSttProviderMeta {
  id: CopilotSttProvider;
  label: string;
  enabledByDefault: boolean;
  availableInThisPhase: boolean;
  privacyMode: CopilotSttPrivacyMode;
  supportsArabic: CopilotSttArabicSupport;
  supportsEgyptianDialect: CopilotSttArabicSupport;
  requiresNetwork: boolean;
  requiresLocalBinary: boolean;
  requiresModelFile: boolean;
  riskLevel: CopilotSttRiskLevel;
  recommendation: CopilotSttRecommendation;
  notes: string;
}

const REGISTRY: Record<CopilotSttProvider, CopilotSttProviderMeta> = {
  disabled: {
    id: 'disabled', label: 'معطّل', enabledByDefault: false, availableInThisPhase: true,
    privacyMode: 'local_only', supportsArabic: 'none', supportsEgyptianDialect: 'none',
    requiresNetwork: false, requiresLocalBinary: false, requiresModelFile: false,
    riskLevel: 'low', recommendation: 'disabled_only', notes: 'Default. No audio, no provider.',
  },
  local_whisper: {
    id: 'local_whisper', label: 'Whisper محلي', enabledByDefault: false, availableInThisPhase: false,
    privacyMode: 'local_only', supportsArabic: 'full', supportsEgyptianDialect: 'partial',
    requiresNetwork: false, requiresLocalBinary: true, requiresModelFile: true,
    riskLevel: 'medium', recommendation: 'recommended', notes: 'Offline, private; needs binary + model.',
  },
  browser_web_speech: {
    id: 'browser_web_speech', label: 'متصفح', enabledByDefault: false, availableInThisPhase: false,
    privacyMode: 'external', supportsArabic: 'partial', supportsEgyptianDialect: 'weak',
    requiresNetwork: true, requiresLocalBinary: false, requiresModelFile: false,
    riskLevel: 'high', recommendation: 'not_recommended', notes: 'Often sends audio externally; weak dialect.',
  },
  external_api: {
    id: 'external_api', label: 'خدمة خارجية', enabledByDefault: false, availableInThisPhase: false,
    privacyMode: 'external', supportsArabic: 'full', supportsEgyptianDialect: 'provider_dependent',
    requiresNetwork: true, requiresLocalBinary: false, requiresModelFile: false,
    riskLevel: 'high', recommendation: 'optional', notes: 'Best accuracy; audio leaves device; opt-in only.',
  },
};

export function getCopilotSttProviderRegistry(): CopilotSttProviderMeta[] {
  return Object.values(REGISTRY);
}

export function getCopilotSttProviderMeta(providerId: CopilotSttProvider): CopilotSttProviderMeta {
  return REGISTRY[providerId];
}

// In this phase NO real provider is usable — only 'disabled'. Even if a config flag were flipped, this
// gate keeps every real provider blocked until a separately-approved enablement phase.
export function isCopilotSttProviderUsable(_config: CopilotSttProviderConfig, providerId: CopilotSttProvider): boolean {
  if (providerId !== 'disabled') return false;
  return REGISTRY[providerId].availableInThisPhase;
}

export function explainCopilotSttProviderBlock(providerId: CopilotSttProvider): string {
  if (providerId === 'disabled') return 'المزوّد المعطّل هو الوحيد المتاح في هذه المرحلة.';
  return `المزوّد "${providerId}" غير متاح في هذه المرحلة — STT معطّل حتى مرحلة تفعيل منفصلة.`;
}
