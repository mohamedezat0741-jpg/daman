// Phase 115B/115E: DAMAN Copilot draft preview — STATIC placeholder. No data, no service calls. Previews
// what the import/draft result will show once preview-first analysis is wired in a later phase.
const PREVIEW_LINES = [
  'ستظهر هنا نتيجة تحليل ملف المنتجات',
  'الأخطاء والتحذيرات',
  'مطابقة الصور',
  'جاهز للاستيراد / غير جاهز',
];

export function CopilotDraftPreview() {
  return (
    <div className="rounded-xl border border-slate-700/70 bg-slate-900/40 p-3">
      <div className="text-[11px] font-bold text-slate-300">معاينة المسودة</div>
      <ul className="mt-1 space-y-0.5 text-[11px] text-slate-500">
        {PREVIEW_LINES.map((line) => <li key={line}>• {line}</li>)}
      </ul>
      <div className="mt-1 text-[10px] text-slate-600">ستظهر المسودات هنا قبل الموافقة — بدون أي بيانات في هذه المرحلة.</div>
      <div className="mt-0.5 text-[10px] text-slate-600">ستظهر معاينة ربط الصور بعد تحليل ملف المنتجات.</div>
    </div>
  );
}
