import type { CopilotReadOnlyResultPreview } from './copilotReadOnlyActionPilot';

// Phase 117N: DAMAN Copilot read-only action RESULT card — pure presentational, LOCAL preview only. No
// data source, no mutation, no backend.
export function CopilotReadOnlyActionResultCard({ result }: { result: CopilotReadOnlyResultPreview }) {
  return (
    <div className="rounded-lg border border-emerald-700/40 bg-emerald-950/20 p-2 text-[10px] text-emerald-100">
      <div className="font-bold">نتيجة المعاينة</div>
      <div className="mt-1 text-emerald-200/90">{result.metricLabel}: {result.value}</div>
      <div className="mt-0.5 text-[9px] text-emerald-200/70">{result.note} · الثقة: {result.confidence}</div>
      <div className="mt-0.5 text-[9px] text-slate-400">لا يوجد تعديل على البيانات</div>
    </div>
  );
}
