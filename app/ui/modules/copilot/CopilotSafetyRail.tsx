// Phase 115B: DAMAN Copilot safety rail — static, UI-only. States the assistant's hard limits at all
// times. No logic, no data calls, no execution.
const COPILOT_SAFETY = [
  'قراءة وتحليل',
  'مسودات فقط',
  'معاينة قبل التنفيذ',
  'موافقة بشرية',
  'تنفيذ عبر خدمات DAMAN فقط',
  'لا إرسال تلقائي',
  'لا تعديل مالي مباشر',
  'لا استيراد منتجات بدون مراجعة',
];

export function CopilotSafetyRail() {
  return (
    <div className="rounded-xl border border-emerald-700/30 bg-emerald-950/20 p-2">
      <div className="mb-1 text-[11px] font-bold text-emerald-100">حدود الأمان</div>
      <div className="flex flex-wrap gap-1">
        {COPILOT_SAFETY.map((line) => (
          <span key={line} className="rounded-full border border-emerald-700/40 bg-emerald-950/30 px-2 py-0.5 text-[10px] text-emerald-200/90">{line}</span>
        ))}
      </div>
    </div>
  );
}
