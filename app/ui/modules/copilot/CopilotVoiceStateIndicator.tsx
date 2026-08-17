// Phase 117E: DAMAN Copilot voice state indicator — pure presentational LABEL only. No audio, no mic, no
// state machine. Voice is not enabled in this phase.
export type CopilotVoiceState = 'idle' | 'listening_demo' | 'transcribing_demo' | 'thinking_demo' | 'speaking_demo' | 'needs_approval_demo' | 'disabled';

const VOICE_STATE_LABEL: Record<CopilotVoiceState, string> = {
  idle: 'جاهز',
  listening_demo: 'استماع تجريبي',
  transcribing_demo: 'تحويل النص',
  thinking_demo: 'يفكّر',
  speaking_demo: 'يتحدث',
  needs_approval_demo: 'ينتظر الموافقة',
  disabled: 'الصوت غير مفعل بعد',
};

export function CopilotVoiceStateIndicator({ state = 'disabled' }: { state?: CopilotVoiceState }) {
  return <span className="rounded-full border border-slate-700 bg-slate-900/60 px-2 py-0.5 text-[9px] text-slate-400">{VOICE_STATE_LABEL[state] ?? 'الصوت غير مفعل بعد'}</span>;
}
