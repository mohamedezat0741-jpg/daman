import type { CopilotVoiceCommandDraft } from './voice/copilotVoiceCommandDraft';
import { CopilotCommandStatusBadge } from './CopilotCommandStatusBadge';

// Phase 117M: DAMAN Copilot voice-command review card — pure presentational. Shows the transcript for
// review BEFORE it becomes an intent draft, then shows the resulting draft. Local + draft-only: no STT, no
// audio, no execution.
interface CopilotVoiceCommandReviewCardProps {
  transcript: string;
  commandDraft: CopilotVoiceCommandDraft | null;
  onConfirm: () => void;
  onClear: () => void;
}

export function CopilotVoiceCommandReviewCard({ transcript, commandDraft, onConfirm, onClear }: CopilotVoiceCommandReviewCardProps) {
  return (
    <div className="rounded-lg border border-slate-700/70 bg-slate-900/40 p-2 text-right" dir="rtl">
      <div className="text-[11px] font-bold text-slate-300">مراجعة الأمر الصوتي</div>
      <div className="mt-0.5 text-[10px] text-slate-500">راجع النص قبل تحويله لأمر</div>
      {!commandDraft ? (
        <>
          <div className="mt-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-100">{transcript}</div>
          <div className="mt-1 flex flex-wrap gap-2">
            <button type="button" onClick={onConfirm} disabled={!transcript.trim()} className="rounded-lg bg-cyan-600 px-2 py-1 text-[10px] font-bold text-white disabled:opacity-50">تحويل لمسودة أمر</button>
            <button type="button" onClick={onClear} className="rounded-lg border border-slate-700 px-2 py-1 text-[10px] text-slate-300 hover:bg-slate-800">مسح</button>
          </div>
        </>
      ) : (
        <div className="mt-1 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-slate-300">{commandDraft.intentDraft.title}</span>
            <CopilotCommandStatusBadge status={commandDraft.intentDraft.status} />
          </div>
          <div className="text-[10px] text-slate-400">النية: {commandDraft.intentDraft.intent}</div>
          <div className="text-[9px] text-slate-500">مصدر الأمر: نص صوتي محلي · مسودة فقط</div>
          <div className="text-[9px] text-amber-200/80">لا يوجد تنفيذ في هذه المرحلة</div>
        </div>
      )}
      <div className="mt-1 text-[9px] text-slate-500">لم يتم استخدام STT · لم يتم تسجيل صوت</div>
    </div>
  );
}
