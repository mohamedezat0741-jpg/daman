import type { MetricDeltaPresentation } from '../../../report-metric.utils.js';

type KpiCardProps = {
  title: string;
  value: string;
  hint?: string;
  comparison?: MetricDeltaPresentation;
  active?: boolean;
  onClick?: () => void;
};

export function KpiCard({ title, value, hint, comparison, active = false, onClick }: KpiCardProps) {
  const comparisonTone = comparison?.tone === 'success'
    ? 'border-emerald-700/40 bg-emerald-950/10 text-emerald-100'
    : comparison?.tone === 'danger'
      ? 'border-rose-700/40 bg-rose-950/10 text-rose-100'
      : 'border-slate-700/70 bg-slate-900/60 text-slate-200';

  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full rounded-3xl border p-5 text-right shadow-lg shadow-black/10 transition ${active ? 'border-emerald-500/60 bg-emerald-950/10' : 'border-slate-800/80 bg-slate-950/85'} ${onClick ? 'hover:border-emerald-500/60 hover:bg-slate-900/90' : ''}`}
    >
      <div className="text-xs text-slate-500">{title}</div>
      <div className="mt-3 text-3xl font-bold text-emerald-300">{value}</div>
      {hint ? <div className="mt-2 text-xs text-slate-400">{hint}</div> : null}
      {comparison ? (
        <div className={`mt-4 rounded-2xl border p-3 text-xs ${comparisonTone}`}>
          <div className="flex items-center justify-between gap-3">
            <span className="text-slate-300">{comparison.label}</span>
            <span className="font-semibold">{comparison.previousDisplay}</span>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            <div>
              <div className="text-[11px] text-slate-400">القيمة الحالية</div>
              <div className="mt-1 font-semibold">{comparison.currentDisplay}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">الفرق</div>
              <div className="mt-1 font-semibold">{comparison.deltaDisplay}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">نسبة التغير</div>
              <div className="mt-1 font-semibold">{comparison.changePercentDisplay}</div>
            </div>
          </div>
          <div className="mt-3 inline-flex items-center gap-2 font-semibold">
            <span className="text-lg leading-none">{comparison.arrow}</span>
            <span>{comparison.tone === 'success' ? 'تحسن واضح' : comparison.tone === 'danger' ? 'تراجع يحتاج متابعة' : 'بدون تغير ملحوظ'}</span>
          </div>
        </div>
      ) : null}
    </button>
  );
}
