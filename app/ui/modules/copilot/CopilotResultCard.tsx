// Phase 117C: DAMAN Copilot result card — visual only, local/static counts. No data source in this phase.
interface CopilotResultCardProps {
  success?: number;
  skipped?: number;
  warnings?: number;
  errors?: number;
}

export function CopilotResultCard({ success = 0, skipped = 0, warnings = 0, errors = 0 }: CopilotResultCardProps) {
  return (
    <div className="rounded-lg border border-emerald-700/40 bg-emerald-950/20 p-2 text-[10px] text-emerald-100">
      <div className="font-bold">النتيجة</div>
      <div className="mt-1 text-emerald-200/90">نجاح: {success} · متخطّى: {skipped} · تحذيرات: {warnings} · أخطاء: {errors}</div>
    </div>
  );
}
