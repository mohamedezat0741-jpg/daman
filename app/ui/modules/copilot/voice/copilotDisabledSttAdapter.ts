import type { CopilotSttAdapter, CopilotSttInput, CopilotSttProviderStatus, CopilotSttResult } from './copilotSttAdapter.types';

// Phase 117I: DISABLED STT adapter — the only adapter that exists in this phase. It NEVER touches the
// microphone, NEVER records or decodes audio, NEVER calls a provider/backend/local engine. Manual
// transcript text is passed through unchanged (this is NOT speech-to-text); audio input is rejected.
const DISABLED_STATUS: CopilotSttProviderStatus = {
  enabled: false,
  provider: 'disabled',
  reason: 'STT is disabled in this phase',
  privacyMode: 'local_only',
  supportsArabic: false,
  supportsEgyptianDialect: false,
};

export function createCopilotDisabledSttAdapter(): CopilotSttAdapter {
  return {
    getStatus(): CopilotSttProviderStatus {
      return DISABLED_STATUS;
    },
    async transcribe(input: CopilotSttInput): Promise<CopilotSttResult> {
      if (input.source === 'manual_transcript' && typeof input.text === 'string' && input.text.trim().length > 0) {
        // Pass-through of manually-typed text only — NOT transcription.
        return { ok: true, transcript: input.text, confidence: 1, provider: 'disabled', isFinal: true };
      }
      if (input.source === 'future_audio_blob') {
        return { ok: false, errorCode: 'AUDIO_NOT_ACCEPTED_IN_THIS_PHASE', provider: 'disabled', isFinal: false };
      }
      return { ok: false, errorCode: 'STT_DISABLED', provider: 'disabled', isFinal: false };
    },
  };
}

export const copilotDisabledSttAdapter: CopilotSttAdapter = createCopilotDisabledSttAdapter();
