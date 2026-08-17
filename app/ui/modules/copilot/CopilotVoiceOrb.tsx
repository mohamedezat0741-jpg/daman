// Phase 117B: DAMAN Copilot voice orb — pure presentational assistant-state indicator. No microphone, no
// STT, no audio. State is a visual label only in this phase.
interface CopilotVoiceOrbProps {
  state?: 'idle' | 'listening' | 'thinking' | 'speaking' | 'needs_approval';
}

const STATE_LABEL: Record<string, string> = {
  idle: 'جاهز',
  listening: 'يستمع',
  thinking: 'يفكّر',
  speaking: 'يتحدث',
  needs_approval: 'ينتظر الموافقة',
};

export function CopilotVoiceOrb({ state = 'idle' }: CopilotVoiceOrbProps) {
  return (
    <div className="flex flex-col items-center gap-1">
      <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-full border border-cyan-600/50 bg-cyan-900/40 text-lg shadow-inner">🤖</span>
      <span className="rounded-full border border-cyan-700/40 bg-cyan-950/30 px-2 py-0.5 text-[9px] text-cyan-200/90">{STATE_LABEL[state] ?? 'جاهز'}</span>
    </div>
  );
}
