// Phase 117E: DAMAN Copilot push-to-talk STUB — a disabled button only. It does NOT request the
// microphone, NOT use getUserMedia / SpeechRecognition / MediaRecorder / AudioContext, and triggers no
// action. Voice is enabled later in a separate gated phase.
export function CopilotPushToTalkStub() {
  return (
    <button
      type="button"
      disabled
      aria-disabled="true"
      title="الصوت غير مفعل بعد"
      className="cursor-not-allowed rounded-lg border border-slate-700 px-3 py-1.5 text-[11px] text-slate-400 opacity-60"
    >
      اضغط للتحدث — الصوت قريبًا
    </button>
  );
}
