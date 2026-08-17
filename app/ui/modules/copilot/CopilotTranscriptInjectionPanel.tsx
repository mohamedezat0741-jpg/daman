import { useCopilotTranscriptInjection } from './useCopilotTranscriptInjection';

// Phase 117H: DAMAN Copilot LOCAL transcript injection panel — type a "fake transcript" and send it into
// the SAME intent-draft pipeline as typed input. NO microphone, NO audio, NO STT, NO execution. Empty
// transcript cannot submit.
export function CopilotTranscriptInjectionPanel({ onTranscriptSubmit }: { onTranscriptSubmit?: (text: string) => void }) {
  const { transcriptDraft, statusLabel, canSubmit, setText, submit, clear } = useCopilotTranscriptInjection(onTranscriptSubmit);

  return (
    <div className="rounded-lg border border-slate-700/70 bg-slate-900/40 p-2">
      <div className="text-[11px] font-bold text-slate-300">اختبار النص الصوتي</div>
      <div className="mt-0.5 text-[10px] text-slate-500">اكتب نصًا كأنه ناتج من الصوت</div>
      <textarea
        value={transcriptDraft}
        onChange={(event) => setText(event.target.value)}
        placeholder="اكتب نصًا كأنه ناتج من الصوت"
        aria-label="اختبار النص الصوتي"
        className="mt-1 min-h-[48px] w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-[12px] text-slate-100"
      />
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <button type="button" onClick={submit} disabled={!canSubmit} className="rounded-lg bg-cyan-600 px-2 py-1 text-[10px] font-bold text-white disabled:opacity-50">استخدام النص كأمر</button>
        <button type="button" onClick={clear} className="rounded-lg border border-slate-700 px-2 py-1 text-[10px] text-slate-300 hover:bg-slate-800">مسح النص</button>
        <span className="text-[9px] text-slate-500">الحالة: {statusLabel}</span>
      </div>
      <div className="mt-1 text-[9px] text-amber-200/80">هذا اختبار محلي بدون صوت · لا يوجد تسجيل صوتي</div>
      <div className="mt-0.5 text-[9px] text-slate-500">لا يوجد STT في هذه المرحلة</div>
    </div>
  );
}
