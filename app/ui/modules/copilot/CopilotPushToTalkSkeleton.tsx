import { useState } from 'react';

// Phase 117G: DAMAN Copilot push-to-talk SKELETON — visual hold/release states only. It captures NO audio:
// no getUserMedia, no MediaRecorder, no AudioContext, no STT. The button is disabled until LOCAL voice
// permission is granted; press/release only change a local visual state.
export type CopilotVoiceInteractionState = 'idle' | 'press_ready' | 'holding_demo' | 'released_demo' | 'blocked_no_permission' | 'disabled_stt';

const INTERACTION_LABEL: Record<CopilotVoiceInteractionState, string> = {
  idle: 'جاهز',
  press_ready: 'جاهز للضغط',
  holding_demo: 'ضغط (تجريبي)',
  released_demo: 'تمت المعالجة (تجريبي)',
  blocked_no_permission: 'بحاجة إذن الصوت',
  disabled_stt: 'STT غير مفعل',
};

export function CopilotPushToTalkSkeleton({ granted }: { granted: boolean }) {
  const [interaction, setInteraction] = useState<CopilotVoiceInteractionState>('idle');

  const hold = () => { if (granted) setInteraction('holding_demo'); };
  const release = () => { if (granted) setInteraction('released_demo'); };

  const display: CopilotVoiceInteractionState = !granted ? 'blocked_no_permission' : (interaction === 'idle' ? 'press_ready' : interaction);

  return (
    <div className="rounded-lg border border-slate-700/70 bg-slate-900/40 p-2">
      <button
        type="button"
        disabled={!granted}
        onMouseDown={hold}
        onMouseUp={release}
        onMouseLeave={release}
        onKeyDown={hold}
        onKeyUp={release}
        aria-label="اضغط للتحدث"
        className="rounded-lg border border-slate-700 px-3 py-1.5 text-[11px] text-slate-200 disabled:cursor-not-allowed disabled:opacity-50"
      >
        اضغط للتحدث
      </button>
      <div className="mt-1 text-[10px] text-slate-500">اترك الزر للمعالجة</div>
      <div className="mt-1 text-[10px] text-slate-400">الحالة: {INTERACTION_LABEL[display]}</div>
      <div className="mt-1 text-[9px] text-amber-200/80">STT غير مفعل · لن يتم تسجيل الصوت في هذه المرحلة</div>
      <div className="mt-0.5 text-[9px] text-slate-500">النص سيظهر هنا لاحقًا</div>
    </div>
  );
}
