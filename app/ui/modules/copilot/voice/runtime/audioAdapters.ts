// DAMAN Copilot — voice runtime audio adapters. THE ONLY file permitted to reference real audio APIs
// (navigator.mediaDevices/getUserMedia, MediaRecorder, speechSynthesis). Every access is capability-guarded so
// the runtime degrades to a safe "unavailable" state when no microphone / no engine / no Arabic voice is present
// (the current machine state). No business-service calls. Real STT (whisper) is not wired yet -> STT reports
// unavailable, so Copilot falls back to text. AWAITING HARDWARE PROOF: real mic capture + real STT/TTS output.
import type { MicCapturePort, SttEnginePort, TtsEnginePort, VoiceRuntimeDeps, FinalCb } from './voiceRuntimeTypes';

const hasWindow = typeof window !== 'undefined';

// ---- safe "unavailable" default ports (fully used now; unit-testable) ----
export function createUnavailableMicPort(): MicCapturePort {
  return { isDeviceAvailable: () => false, start: async () => false, stop: () => {}, dispose: () => {} };
}
export function createUnavailableSttPort(): SttEnginePort {
  return {
    capability: () => 'unavailable', arabicSupported: () => false, streaming: () => false,
    start: (_p, _f, onError) => onError('STT_UNAVAILABLE'), cancel: () => {},
  };
}
export function createUnavailableTtsPort(): TtsEnginePort {
  return {
    capability: () => 'unavailable', arabicSupported: () => false, streaming: () => false,
    speak: (_t, o) => o.onError('TTS_UNAVAILABLE'), stop: () => {},
  };
}

// ---- real browser TTS via speechSynthesis (present in the Electron renderer) ----
export function createBrowserTtsPort(): TtsEnginePort {
  const synth = hasWindow ? (window as unknown as { speechSynthesis?: SpeechSynthesis }).speechSynthesis : undefined;
  const voices = (): SpeechSynthesisVoice[] => {
    try { return synth ? synth.getVoices() : []; } catch { return []; }
  };
  const arabicVoice = (): SpeechSynthesisVoice | undefined => voices().find((v) => /(^|[-_])ar\b|arab/i.test(v.lang) || /arab/i.test(v.name));
  return {
    capability: () => (synth ? 'ready' : 'unavailable'),
    arabicSupported: () => Boolean(arabicVoice()),
    streaming: () => false,
    speak: (text, opts) => {
      if (!synth) { opts.onError('TTS_UNAVAILABLE'); return; }
      try {
        const u = new SpeechSynthesisUtterance(text);
        const ar = arabicVoice();
        if (ar) u.voice = ar;
        u.lang = ar ? ar.lang : 'ar-EG';
        u.volume = opts.volume; u.rate = opts.rate;
        u.onend = () => opts.onDone();
        u.onerror = () => opts.onError('TTS_PLAYBACK_FAILED');
        synth.cancel();
        synth.speak(u);
      } catch { opts.onError('TTS_PLAYBACK_FAILED'); }
    },
    stop: () => { try { synth?.cancel(); } catch { /* ignore */ } },
  };
}

// ---- real microphone capture via getUserMedia (device may be absent -> reports unavailable) ----
export function createMicCapturePort(): MicCapturePort {
  const md = hasWindow ? (navigator as unknown as { mediaDevices?: MediaDevices }).mediaDevices : undefined;
  let stream: MediaStream | null = null;
  return {
    isDeviceAvailable: () => Boolean(md && typeof md.getUserMedia === 'function'),
    start: async (onError) => {
      if (!md || typeof md.getUserMedia !== 'function') { onError('MIC_UNAVAILABLE'); return false; }
      try {
        stream = await md.getUserMedia({ audio: true });
        return Boolean(stream);
      } catch (e) {
        onError((e as { name?: string })?.name === 'NotAllowedError' ? 'MIC_PERMISSION_DENIED' : 'MIC_START_FAILED');
        return false;
      }
    },
    stop: () => { try { stream?.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ } stream = null; },
    dispose: () => { try { stream?.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ } stream = null; },
  };
}

/** Wire the best currently-available ports. STT is unavailable until a local whisper engine is provisioned
 *  (pending hardware); TTS uses the browser voice if present; mic uses getUserMedia (device may be absent). */
export function createDefaultVoiceDeps(onFinalTranscript: FinalCb): VoiceRuntimeDeps {
  return {
    mic: createMicCapturePort(),
    stt: createUnavailableSttPort(),      // no local Arabic STT engine wired yet -> text fallback
    tts: createBrowserTtsPort(),
    onFinalTranscript,
  };
}
