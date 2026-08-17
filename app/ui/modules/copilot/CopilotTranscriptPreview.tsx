// Phase 117E: DAMAN Copilot transcript preview — pure presentational placeholder. No audio, no STT. Until
// voice is enabled (a separate gated phase), it only shows an empty-state line.
export function CopilotTranscriptPreview({ text }: { text?: string }) {
  return (
    <div className="rounded-lg border border-slate-700/70 bg-slate-900/40 p-2">
      <div className="text-[11px] font-bold text-slate-300">معاينة النص الصوتي</div>
      <div className="mt-1 text-[10px] text-slate-500">{text && text.trim() ? text : 'سيظهر النص هنا بعد تفعيل الصوت'}</div>
    </div>
  );
}
