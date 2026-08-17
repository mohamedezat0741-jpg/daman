// Phase 115H: DAMAN Copilot image-mapping summary — pure presentational. Props only, no execution.
interface CopilotImageMappingSummaryProps {
  totalRows: number;
  suggested: number;
  needsReview: number;
}

export function CopilotImageMappingSummary({ totalRows, suggested, needsReview }: CopilotImageMappingSummaryProps) {
  return (
    <div className="rounded-lg border border-slate-700/70 bg-slate-900/50 p-2 text-[10px] text-slate-300">
      <div className="text-[11px] font-bold text-slate-200">ملخص ربط الصور</div>
      <div className="mt-1">إجمالي الصفوف: {totalRows} · اقتراحات: {suggested} · تحتاج مراجعة: {needsReview}</div>
      <div className="mt-1 text-amber-200/80">التنفيذ غير متاح في هذه المرحلة.</div>
    </div>
  );
}
