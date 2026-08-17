// DAMAN Copilot — voice runtime controller (pure PTT + barge-in state machine over injected ports).
// No audio APIs, no business-service calls here — fully unit-testable with fakes.
import type {
  VoiceRuntimeDeps,
  VoiceRuntimeState,
  VoiceRuntimeStatus,
  VoiceCapability,
} from './voiceRuntimeTypes';

export class VoiceRuntimeController {
  private state: VoiceRuntimeState = 'idle';
  private muted = false;
  private partial = '';
  private lastFinal = '';
  private lastSpoken = '';
  private errorCode = '';
  private disposed = false;

  constructor(private readonly deps: VoiceRuntimeDeps) {}

  getStatus(): VoiceRuntimeStatus {
    const cap = (c: VoiceCapability): VoiceCapability => c;
    return {
      state: this.state,
      muted: this.muted,
      stt: cap(this.deps.stt.capability()),
      tts: cap(this.deps.tts.capability()),
      sttStreaming: this.deps.stt.streaming(),
      ttsStreaming: this.deps.tts.streaming(),
      arabicSupported: this.deps.stt.arabicSupported() || this.deps.tts.arabicSupported(),
      micDeviceAvailable: this.deps.mic.isDeviceAvailable(),
      partialTranscript: this.partial,
      lastFinalTranscript: this.lastFinal,
      lastSpokenText: this.lastSpoken,
      errorCode: this.errorCode,
    };
  }

  private set(state: VoiceRuntimeState, errorCode = ''): void {
    this.state = state;
    this.errorCode = errorCode;
    this.deps.onStatus?.(this.getStatus());
  }

  /** Push-to-talk activation. If already SPEAKING this is a BARGE-IN: TTS stops immediately, queued audio is
   *  discarded, and we transition to LISTENING to capture the new request. */
  async activateMic(): Promise<void> {
    if (this.disposed) return;
    if (this.state === 'speaking') {
      this.deps.tts.stop();          // barge-in: stop current speech, discard queued audio
      this.set('interrupted');
    }
    if (!this.deps.mic.isDeviceAvailable()) {
      this.set('error', 'MIC_UNAVAILABLE');
      return;
    }
    if (this.deps.stt.capability() !== 'ready') {
      this.set('error', 'STT_UNAVAILABLE');   // fallback: UI shows "type instead"; text Copilot unaffected
      return;
    }
    this.partial = '';
    const ok = await this.deps.mic.start((code) => this.set('error', code));
    if (!ok) {
      this.set('error', 'MIC_START_FAILED');
      return;
    }
    this.set('listening');
    this.deps.vad?.reset();
    this.deps.stt.start(
      (text) => { if (this.state === 'listening' || this.state === 'transcribing') { this.partial = text; this.deps.onStatus?.(this.getStatus()); } },
      (finalText) => this.commitFinal(finalText),
      (code) => this.set('error', code),
    );
  }

  /** End of speech (user release, or VAD-detected end). Moves to TRANSCRIBING; the final transcript arrives async. */
  endSpeech(): void {
    if (this.state !== 'listening') return;
    this.deps.mic.stop();
    this.set('transcribing');
  }

  /** Feed a VAD energy sample; auto-ends speech when the VAD reports end-of-speech. */
  pushVadSample(energy: number, nowMs: number): void {
    if (this.state !== 'listening' || !this.deps.vad) return;
    if (this.deps.vad.push(energy, nowMs)) this.endSpeech();
  }

  /** Only a FINAL transcript is committed to the Copilot pipeline; partials never execute anything. */
  private commitFinal(text: string): void {
    const clean = (text ?? '').trim();
    this.deps.stt.cancel();
    this.deps.mic.stop();
    this.partial = '';
    if (!clean) { this.set('idle'); return; }
    this.lastFinal = clean;
    this.set('idle');
    this.deps.onFinalTranscript(clean);   // routed by the UI into the existing text pipeline (permission/preview/approval)
  }

  /** Cancel before submission — discards any partial without committing. */
  cancelListening(): void {
    if (this.state !== 'listening' && this.state !== 'transcribing') return;
    this.deps.stt.cancel();
    this.deps.mic.stop();
    this.partial = '';
    this.set('idle');
  }

  /** Speak an assistant response (text stays visible regardless). No-op when muted or TTS unavailable. */
  speak(text: string): void {
    if (this.disposed) return;
    const clean = (text ?? '').trim();
    if (!clean) return;
    this.lastSpoken = clean;
    if (this.muted || this.deps.tts.capability() !== 'ready') {
      this.deps.onStatus?.(this.getStatus());   // TTS unavailable/muted → text-only, never an error for Copilot
      return;
    }
    this.set('speaking');
    this.deps.tts.speak(clean, {
      volume: 1,
      rate: 1,
      onDone: () => { if (this.state === 'speaking') this.set('idle'); },
      onError: () => this.set('idle'),          // TTS failure must not break Copilot
    });
  }

  /** Replay the last spoken response using cached text — never regenerates business data. */
  replay(): void {
    if (this.lastSpoken) this.speak(this.lastSpoken);
  }

  /** Stop everything (mic capture, transcription, TTS). No zombie audio. */
  stop(): void {
    this.deps.tts.stop();
    this.deps.stt.cancel();
    this.deps.mic.stop();
    if (this.state !== 'idle') this.set('idle');
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted && this.state === 'speaking') { this.deps.tts.stop(); this.set('idle'); }
    else this.deps.onStatus?.(this.getStatus());
  }

  isMuted(): boolean { return this.muted; }

  /** Cleanup on drawer/app close — releases the mic stream so nothing survives shutdown. */
  dispose(): void {
    this.disposed = true;
    this.deps.tts.stop();
    this.deps.stt.cancel();
    this.deps.mic.stop();
    this.deps.mic.dispose();
    this.state = 'idle';
  }
}
