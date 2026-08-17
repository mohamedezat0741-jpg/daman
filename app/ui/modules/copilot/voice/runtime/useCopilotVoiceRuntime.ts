import { useEffect, useRef, useState } from 'react';
import { VoiceRuntimeController } from './voiceRuntimeController';
import { createDefaultVoiceDeps } from './audioAdapters';
import type { VoiceRuntimeStatus } from './voiceRuntimeTypes';

// Typed voice-runtime hook consumed by the UI. It owns one VoiceRuntimeController wired to the default ports
// (mic via getUserMedia, TTS via speechSynthesis, STT unavailable until a local engine is provisioned). The
// FINAL transcript is routed back to the caller, which feeds it into the existing Copilot text pipeline — the
// hook never calls a business service. The controller is disposed on unmount so no mic stream survives close.
export function useCopilotVoiceRuntime(onFinalTranscript: (text: string) => void) {
  const cbRef = useRef(onFinalTranscript);
  cbRef.current = onFinalTranscript;
  const [status, setStatus] = useState<VoiceRuntimeStatus | null>(null);
  const ref = useRef<VoiceRuntimeController | null>(null);
  if (!ref.current) {
    const deps = createDefaultVoiceDeps((t) => cbRef.current(t));
    deps.onStatus = (s) => setStatus(s);
    ref.current = new VoiceRuntimeController(deps);
  }
  const controller = ref.current;
  useEffect(() => () => controller.dispose(), [controller]);
  return {
    status: status ?? controller.getStatus(),
    activateMic: () => controller.activateMic(),
    endSpeech: () => controller.endSpeech(),
    cancel: () => controller.cancelListening(),
    stop: () => controller.stop(),
    setMuted: (m: boolean) => controller.setMuted(m),
    replay: () => controller.replay(),
    speak: (t: string) => controller.speak(t),
  };
}
