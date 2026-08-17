// Phase 115G: DAMAN Copilot import-draft summary — pure presentational. Props only, no bridge, no service,
// no mutation. Preview-only.
interface CopilotImportDraftSummaryProps {
  totalRows: number;
  validRows: number;
  issueCount: number;
  readyToImport: boolean;
}

export function CopilotImportDraftSummary({ totalRows, validRows, issueCount, readyToImport }: CopilotImportDraftSummaryProps) {
  const statusLabel = !readyToImport ? 'غير جاهز للاستيراد' : issueCount > 0 ? 'يحتاج مراجعة' : 'جاهز للمعاينة';
  return (
    <div className="rounded-lg border border-slate-700/70 bg-slate-900/50 p-2 text-[10px] text-slate-300">
      <div className="text-[11px] font-bold text-slate-200">ملخص مسودة الاستيراد</div>
      <div className="mt-1">إجمالي الصفوف: {totalRows} · الصالحة: {validRows} · المشاكل: {issueCount}</div>
      <div className="mt-0.5">الحالة: <span className={readyToImport ? 'text-emerald-300' : 'text-rose-300'}>{statusLabel}</span></div>
      <div className="mt-0.5">جاهز للاستيراد: <span className={readyToImport ? 'text-emerald-300' : 'text-rose-300'}>{readyToImport ? 'نعم' : 'لا'}</span></div>
      <div className="mt-1 text-amber-200/80">هذه مسودة معاينة فقط. لا يتم إنشاء منتجات. لا يتم تعديل بيانات.</div>
    </div>
  );
}
