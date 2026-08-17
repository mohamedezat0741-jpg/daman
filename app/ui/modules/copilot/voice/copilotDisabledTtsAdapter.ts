import type { CopilotTtsAdapter, CopilotTtsInput, CopilotTtsProviderStatus, CopilotTtsResult } from './copilotTtsAdapter.types';

// Phase 117L: DISABLED TTS adapter — the only adapter that exists in this phase. It NEVER plays audio,
// NEVER calls speechSynthesis, NEVER creates an Audio/AudioContext, NEVER calls a provider/backend. A
// visual_only request is acknowledged WITHOUT sound; audio output is rejected.
const DISABLED_STATUS: CopilotTtsProviderStatus = {
  enabled: false,
  provider: 'disabled',
  reason: 'TTS is disabled in this phase',
  privacyMode: 'local_only',
  supportsArabic: false,
  supportsEgyptianDialect: false,
};

export function createCopilotDisabledTtsAdapter(): CopilotTtsAdapter {
  return {
    getStatus(): CopilotTtsProviderStatus {
      return DISABLED_STATUS;
    },
    async speak(input: CopilotTtsInput): Promise<CopilotTtsResult> {
      if (input.mode === 'visual_only') {
        // Visual acknowledgement only — NO audio is produced.
        return { ok: true, spoken: false, provider: 'disabled', isFinal: true };
      }
      if (input.mode === 'future_audio') {
        return { ok: false, errorCode: 'AUDIO_OUTPUT_NOT_ACCEPTED_IN_THIS_PHASE', provider: 'disabled', isFinal: false };
      }
      return { ok: false, errorCode: 'TTS_DISABLED', provider: 'disabled', isFinal: false };
    },
    async stop(): Promise<void> {
      // No-op: nothing is ever playing in this phase.
    },
  };
}

export const copilotDisabledTtsAdapter: CopilotTtsAdapter = createCopilotDisabledTtsAdapter();
