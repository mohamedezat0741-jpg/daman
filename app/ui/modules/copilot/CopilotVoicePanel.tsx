import { CopilotVoiceStateIndicator } from './CopilotVoiceStateIndicator';
import { CopilotTranscriptPreview } from './CopilotTranscriptPreview';
import { useCopilotVoicePermission } from './useCopilotVoicePermission';
import { CopilotVoicePermissionCard } from './CopilotVoicePermissionCard';
import { CopilotPushToTalkSkeleton } from './CopilotPushToTalkSkeleton';
import { CopilotTranscriptInjectionPanel } from './CopilotTranscriptInjectionPanel';
import { CopilotTtsControl } from './CopilotTtsControl';
import { useCopilotVoiceCommandDraft } from './voice/useCopilotVoiceCommandDraft';
import { CopilotVoiceCommandReviewCard } from './CopilotVoiceCommandReviewCard';

// Phase 117E/117G/117H: DAMAN Copilot voice panel — a premium voice-first VISUAL skeleton. It adds a LOCAL
// permission toggle + a push-to-talk skeleton (visual hold/release only) + a local transcript injection
// test that feeds the SAME intent pipeline as typed input. It enables NO audio: no microphone, no STT/TTS,
// no recorder, no AudioContext, no service. Voice commands will still require visible approval later.
export function CopilotVoicePanel({ onTranscriptSubmit }: { onTranscriptSubmit?: (text: string) => void }) {
  const { permissionState, isGranted, grantLocal, revoke } = useCopilotVoicePermission();
  // Phase 117M: transcript → review → explicit confirm → same intent-draft pipeline (onTranscriptSubmit).
  const { pendingTranscript, commandDraft, hasPending, reviewTranscript, confirmToIntentDraft, clearVoiceCommand } = useCopilotVoiceCommandDraft(onTranscriptSubmit);

  return (
    <div className="rounded-xl border border-slate-700/70 bg-slate-900/40 p-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-slate-300">التجربة الصوتية</span>
        <CopilotVoiceStateIndicator state="disabled" />
      </div>
      <div className="mt-1 text-[10px] text-slate-500">تجربة صوتية قيد التجهيز</div>

      <div className="mt-2 space-y-2">
        <CopilotVoicePermissionCard permissionState={permissionState} onGrant={grantLocal} onRevoke={revoke} />
        <CopilotPushToTalkSkeleton granted={isGranted} />
        <CopilotTranscriptInjectionPanel onTranscriptSubmit={reviewTranscript} />
        {hasPending || commandDraft ? (
          <CopilotVoiceCommandReviewCard transcript={pendingTranscript} commandDraft={commandDraft} onConfirm={confirmToIntentDraft} onClear={clearVoiceCommand} />
        ) : null}
        <CopilotTranscriptPreview />
        <CopilotTtsControl />
      </div>

      <div className="mt-2 text-[9px] text-amber-200/80">لا تنفيذ بالأوامر الصوتية بدون موافقة</div>
      <div className="mt-0.5 text-[9px] text-slate-500">الصوت غير مفعل بعد · الصوت قريبًا</div>
    </div>
  );
}
