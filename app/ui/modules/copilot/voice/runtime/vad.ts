// DAMAN Copilot — voice activity detection (pure, injectable). Detects end-of-speech from a normalized energy
// stream + a bounded silence timeout, tuned conservatively so natural Arabic pauses are not cut short.
import type { VadPort } from './voiceRuntimeTypes';

export interface VadConfig {
  speechThreshold: number;   // energy above this counts as speech
  silenceMs: number;         // trailing silence needed to end speech (tolerant of Arabic pauses)
  minSpeechMs: number;       // require some speech before an end can trigger
  maxUtteranceMs: number;    // hard cap so recording is never indefinite
}

export const DEFAULT_VAD_CONFIG: VadConfig = {
  speechThreshold: 0.06,
  silenceMs: 1200,
  minSpeechMs: 300,
  maxUtteranceMs: 20000,
};

export function createVad(config: VadConfig = DEFAULT_VAD_CONFIG): VadPort {
  let startedMs = -1;
  let lastSpeechMs = -1;
  let sawSpeech = false;

  return {
    reset(): void { startedMs = -1; lastSpeechMs = -1; sawSpeech = false; },
    push(energy: number, nowMs: number): boolean {
      if (startedMs < 0) startedMs = nowMs;
      if (nowMs - startedMs >= config.maxUtteranceMs) return true;            // hard cap first: never record forever
      if (energy >= config.speechThreshold) {
        sawSpeech = true;
        lastSpeechMs = nowMs;
        return false;
      }
      if (!sawSpeech || nowMs - startedMs < config.minSpeechMs) return false; // wait for real speech first
      return lastSpeechMs >= 0 && nowMs - lastSpeechMs >= config.silenceMs;   // end after tolerant trailing silence
    },
  };
}
