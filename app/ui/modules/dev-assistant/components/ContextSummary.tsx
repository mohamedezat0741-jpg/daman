// Presentational-only. Compact summary of the context already collected in
// DevAssistantPage state (selected/discovered/recommended counts). No actions.

export function ContextSummary({
  selectedCount,
  maxFiles,
  discoveredCount,
  recommendedCount
}: {
  selectedCount: number;
  maxFiles: number;
  discoveredCount: number;
  recommendedCount: number;
}) {
  return (
    <div className="mb-3 grid grid-cols-3 gap-2 text-center text-xs text-slate-300">
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-2 py-2">
        <div className="text-slate-500">للقراءة العميقة</div>
        <div className="mt-1 font-bold text-slate-100">{selectedCount}/{maxFiles}</div>
      </div>
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-2 py-2">
        <div className="text-slate-500">مرشحات مكتشفة</div>
        <div className="mt-1 font-bold text-slate-100">{discoveredCount}</div>
      </div>
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-2 py-2">
        <div className="text-slate-500">ترشيح مقترح</div>
        <div className="mt-1 font-bold text-slate-100">{recommendedCount}</div>
      </div>
    </div>
  );
}
