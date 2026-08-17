// Phase 115B: DAMAN Copilot action cards — STATIC placeholders only. Each card is disabled and performs
// NO action (no onClick execution, no data calls). Real behavior arrives in later, approval-gated phases.
const ACTION_CARDS = [
  'تحليل المبيعات',
  'مراجعة المخزون',
  'رفع منتجات',
  'ربط صور المنتجات',
  'تجهيز بيع',
  'متابعة عميل',
  'مسودة واتساب',
  'طلب ترقية قدرة',
];

export function CopilotActionCards() {
  return (
    <div className="rounded-xl border border-slate-700/70 bg-slate-900/40 p-2">
      <div className="mb-1 text-[11px] font-bold text-slate-300">قدرات قادمة</div>
      <div className="grid grid-cols-2 gap-1.5">
        {ACTION_CARDS.map((card) => (
          <div key={card} className="flex items-center justify-between rounded-lg border border-slate-700/70 bg-slate-900/50 px-2 py-1.5 text-[11px] text-slate-300 opacity-70" aria-disabled="true">
            <span>{card}</span>
            <span className="rounded-full border border-slate-600 px-1.5 py-0.5 text-[9px] text-slate-400">قريبًا</span>
          </div>
        ))}
      </div>
    </div>
  );
}
