// DAMAN Copilot voice runtime — public surface (dedicated audio boundary).
export * from './voiceRuntimeTypes';
export { VoiceRuntimeController } from './voiceRuntimeController';
export { createVad, DEFAULT_VAD_CONFIG, type VadConfig } from './vad';
export {
  type CopilotVoiceSettings,
  DEFAULT_COPILOT_VOICE_SETTINGS,
  normalizeVoiceSettings,
} from './voiceSettings';
export {
  createUnavailableMicPort,
  createUnavailableSttPort,
  createUnavailableTtsPort,
  createBrowserTtsPort,
  createMicCapturePort,
  createDefaultVoiceDeps,
} from './audioAdapters';
