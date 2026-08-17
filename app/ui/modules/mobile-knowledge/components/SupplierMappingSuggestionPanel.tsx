import type { MappingSuggestionResult } from './supplier-acceptance-view-types';

// Phase MKI-15 (Workstream B): READ-ONLY mapping suggestion panel. Purely presentational — the parent orchestrator
// performs the (read-only) suggest bridge call on explicit click. Suggestions are ADVISORY ONLY: nothing here (and
// nothing in the backend channel) creates or updates a template; applying a suggestion remains a separate, explicit,
// confirmed MKI-11A template action. Low-confidence suggestions are flagged and never auto-applied.

const CLASS_AR: Record<string, { label: string; cls: string }> = {
  mapped: { label: 'مُطابَق', cls: 'border-emerald-700 bg-emerald-900/40 text-emerald-100' },
  out_of_scope: { label: 'خارج النطاق (مالي/مخزون)', cls: 'border-amber-700 bg-amber-900/40 text-amber-100' },
  needs_review: { label: 'يحتاج مراجعة (ادعاء توافق)', cls: 'border-violet-700 bg-violet-900/40 text-violet-100' },
  unmapped: { label: 'غير معروف', cls: 'border-slate-700 bg-slate-800/60 text-slate-300' },
};
const CONF_AR: Record<string, string> = { high: 'ثقة عالية', medium: 'ثقة متوسطة', low: 'ثقة منخفضة' };

export function SupplierMappingSuggestionPanel({ result, loading, disabled, onLoad }: {
  result: MappingSuggestionResult | null;
  loading: boolean;
  disabled: boolean;
  onLoad: () => void; // click-gated by the parent (never on mount / never in a useEffect)
}) {
  return (
    <div data-section="mapping-suggestions" className="rounded-xl border border-slate-800 bg-slate-950/40 p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] font-black text-slate-100">اقتراحات مطابقة الأعمدة (قراءة فقط — لا تُحفظ تلقائيًا)</div>
        <button type="button" onClick={onLoad} disabled={disabled || loading}
          className="rounded-md border border-cyan-700 bg-cyan-900/30 px-2 py-1 text-[10px] text-cyan-100 hover:bg-cyan-900/50 disabled:opacity-50">
          {loading ? '…' : 'تحليل الأعمدة واقتراح المطابقة'}
        </button>
      </div>
      <div className="text-[10px] text-slate-500">
        الاقتراحات استشارية فقط: لا يُنشأ قالب ولا يُعدَّل قالب تلقائيًا. أعمدة السعر/الكمية تُستبعد دائمًا،
        وادعاءات التوافق تبقى للمراجعة البشرية، وأي تعديل قالب يتطلب تأكيدًا صريحًا من شاشة القوالب.
      </div>

      {result ? (
        <>
          <div className="flex flex-wrap gap-1 text-[10px]">
            <span className="rounded-full border border-emerald-700 bg-emerald-900/40 px-2 py-0.5 text-emerald-100">مُطابَق: {result.summary.mapped}</span>
            <span className="rounded-full border border-amber-700 bg-amber-900/40 px-2 py-0.5 text-amber-100">خارج النطاق: {result.summary.outOfScope}</span>
            <span className="rounded-full border border-violet-700 bg-violet-900/40 px-2 py-0.5 text-violet-100">يحتاج مراجعة: {result.summary.needsReview}</span>
            <span className="rounded-full border border-slate-700 bg-slate-800/60 px-2 py-0.5">غير معروف: {result.summary.unmapped}</span>
            <span className="rounded-full border border-slate-700 bg-slate-800/60 px-2 py-0.5">ثقة عالية: {result.summary.highConfidence} · متوسطة: {result.summary.mediumConfidence} · منخفضة: {result.summary.lowConfidence}</span>
          </div>

          {result.summary.duplicateTargets.length ? (
            <div className="rounded-lg border border-amber-800/60 bg-amber-950/10 p-2 text-[10px] text-amber-200">
              أعمدة متعددة تقترح نفس الهدف: {result.summary.duplicateTargets.map((d) => `${d.target} ← (${d.headers.join('، ')})`).join(' · ')} — راجعها يدويًا قبل بناء القالب.
            </div>
          ) : null}

          <div className="overflow-x-auto">
            <table className="w-full text-[10px] text-slate-300">
              <thead>
                <tr className="text-slate-500">
                  <th className="px-1 text-start">العمود في الملف</th>
                  <th className="px-1 text-start">الهدف المقترح</th>
                  <th className="px-1 text-start">التصنيف</th>
                  <th className="px-1 text-start">الثقة</th>
                  <th className="px-1 text-start">السبب</th>
                  <th className="px-1 text-start">قرار يدوي؟</th>
                </tr>
              </thead>
              <tbody>
                {result.suggestions.map((s, i) => {
                  const c = CLASS_AR[s.classification] ?? CLASS_AR.unmapped;
                  return (
                    <tr key={`sg-${i}`} className="border-t border-slate-800">
                      <td className="px-1 font-mono" dir="auto">{s.sourceHeader}</td>
                      <td className="px-1 font-mono" dir="ltr">{s.suggestedTarget ?? '—'}</td>
                      <td className="px-1"><span className={`rounded-full border px-2 py-0.5 ${c.cls}`}>{c.label}</span></td>
                      <td className={`px-1 ${s.confidence === 'low' ? 'text-rose-300' : s.confidence === 'medium' ? 'text-amber-300' : 'text-emerald-300'}`}>{CONF_AR[s.confidence]}</td>
                      <td className="px-1">{s.reasonAr}{s.alreadyInTemplate ? ' · (معين مسبقًا في القالب)' : ''}{s.duplicateTargetWith.length ? ` · يتشارك الهدف مع: ${s.duplicateTargetWith.join('، ')}` : ''}</td>
                      <td className="px-1">{s.requiresManualDecision ? 'نعم' : 'اختياري'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="rounded-lg border border-dashed border-slate-700 bg-slate-950/30 p-2 text-center text-[10px] text-slate-500">
          أنشئ معاينة أولًا ثم اضغط «تحليل الأعمدة» لعرض الاقتراحات.
        </div>
      )}
    </div>
  );
}
