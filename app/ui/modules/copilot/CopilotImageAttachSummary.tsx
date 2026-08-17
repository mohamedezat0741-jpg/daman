// Phase 116C: DAMAN Copilot image-attach summary — pure presentational. Props only.
interface CopilotImageAttachSummaryProps {
  total: number;
  matched: number;
  needsReview: number;
  blocked: number;
}

export function CopilotImageAttachSummary({ total, matched, needsReview, blocked }: CopilotImageAttachSummaryProps) {
  return (
    <div className="rounded-lg border border-slate-700/70 bg-slate-900/50 p-2 text-[10px] text-slate-300">
      <div className="text-[11px] font-bold text-slate-200">ملخص ربط الصور</div>
      <div className="mt-1">إجمالي: {total} · مطابقة: <span className="text-emerald-300">{matched}</span> · تحتاج مراجعة: <span className="text-amber-300">{needsReview}</span> · محظورة: <span className="text-rose-300">{blocked}</span></div>
    </div>
  );
}
