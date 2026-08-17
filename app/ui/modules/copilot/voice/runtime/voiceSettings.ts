// DAMAN Copilot — voice settings model + SAFE defaults. Local-first, privacy-preserving. No wake word,
// no always-listening, no auto-start microphone, no raw-audio retention.
export interface CopilotVoiceSettings {
  voiceEnabled: boolean;
  sttProvider: 'disabled' | 'local_whisper' | 'browser_web_speech' | 'external_api';
  sttModelPath: string;
  ttsProvider: 'disabled' | 'system_sapi' | 'browser_web_speech' | 'external_api';
  voice: string;
  speakingRate: number;     // 0.5 .. 2.0
  volume: number;           // 0 .. 1
  autoPlayReplies: boolean;
  pushToTalk: boolean;
  handsFree: boolean;
  retainRawAudio: boolean;
}

export const DEFAULT_COPILOT_VOICE_SETTINGS: CopilotVoiceSettings = {
  voiceEnabled: false,        // enabled only after explicit configuration + provider availability
  sttProvider: 'disabled',
  sttModelPath: '',
  ttsProvider: 'disabled',
  voice: '',
  speakingRate: 1,
  volume: 1,
  autoPlayReplies: false,     // do not speak automatically by default
  pushToTalk: true,           // push-to-talk is the safe default workflow
  handsFree: false,           // opt-in only; never default
  retainRawAudio: false,      // privacy: never keep raw microphone audio
};

export function normalizeVoiceSettings(input: Partial<CopilotVoiceSettings> | null | undefined): CopilotVoiceSettings {
  const s = { ...DEFAULT_COPILOT_VOICE_SETTINGS, ...(input ?? {}) };
  s.speakingRate = Math.min(2, Math.max(0.5, Number(s.speakingRate) || 1));
  s.volume = Math.min(1, Math.max(0, Number(s.volume) || 1));
  // hard safety: raw-audio retention and hands-free are never silently on
  if (input?.retainRawAudio !== true) s.retainRawAudio = false;
  return s;
}
