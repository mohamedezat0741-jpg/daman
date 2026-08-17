import type { CopilotSttProvider } from './copilotSttAdapter.types';
import { getCopilotSttProviderMeta, type CopilotSttRecommendation } from './copilotSttProviderRegistry';

// Phase 117J: DAMAN Copilot STT provider RECOMMENDATIONS — design metadata only. No runtime, no provider.
export interface CopilotSttRecommendationView {
  id: CopilotSttProvider;
  recommendation: CopilotSttRecommendation;
  summary: string;
}

export function getCopilotSttRecommendation(providerId: CopilotSttProvider): CopilotSttRecommendationView {
  const meta = getCopilotSttProviderMeta(providerId);
  return { id: providerId, recommendation: meta.recommendation, summary: meta.notes };
}

// Design-level preference order for a future enablement phase (local-first, privacy-first).
export const COPILOT_STT_PREFERENCE_ORDER: CopilotSttProvider[] = ['local_whisper', 'external_api', 'browser_web_speech', 'disabled'];

export function getRecommendedCopilotSttProvider(): CopilotSttProvider {
  return 'local_whisper';
}
