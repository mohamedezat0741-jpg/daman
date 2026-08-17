// Phase 117L: DAMAN Copilot TTS control — VISUAL ONLY. It plays NO audio: no speechSynthesis, no Audio,
// no AudioContext, no provider. The play button is disabled; this only shows that spoken responses are a
// future, separately-gated capability.
export function CopilotTtsControl() {
  return (
    <div className="rounded-lg border border-slate-700/70 bg-slate-900/40 p-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold text-slate-300">الرد الصوتي</span>
        <span className="rounded-full border border-slate-600 px-1.5 py-0.5 text-[9px] text-slate-400">TTS غير مفعل</span>
      </div>
      <div className="mt-2">
        <button type="button" disabled aria-disabled="true" title="لن يتم تشغيل صوت في هذه المرحلة" className="cursor-not-allowed rounded-lg border border-slate-700 px-3 py-1.5 text-[11px] text-slate-400 opacity-60">تشغيل الرد</button>
      </div>
      <div className="mt-1 text-[9px] text-slate-500">لن يتم تشغيل صوت في هذه المرحلة</div>
      <div className="mt-0.5 text-[9px] text-amber-200/80">الصوت للتوضيح فقط ولا ينفذ أوامر</div>
    </div>
  );
}
