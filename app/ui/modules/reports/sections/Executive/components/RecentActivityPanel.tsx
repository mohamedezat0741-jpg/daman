import { TableShell, formatMoney } from '../../../../common/ModuleShell';
import type { FinanceOverview, ReportsOverview } from '../../../../../../shared/types/ipc';

type Props = { overview?: ReportsOverview; finance?: FinanceOverview };

export function RecentActivityPanel({ overview, finance }: Props) {
  const rows = [
    ['وسائل الدفع', `${overview?.paymentMethods?.length ?? 0} وسيلة`],
    ['إجمالي العمولات', formatMoney(overview?.commissionsTotal ?? 0)],
    ['محصل الصيانة', formatMoney(overview?.repairPaymentsTotal ?? 0)],
    ['هامش الربح الإجمالي', `${finance?.grossMarginPct ?? 0}%`],
    ['هامش الربح الصافي', `${finance?.netMarginPct ?? 0}%`]
  ];
  const trend = (finance?.monthlyPnl ?? []).slice(0, 6).reverse();
  const maxNet = Math.max(...trend.map((item) => Math.abs(Number(item.net ?? 0))), 1);

  return (
    <section className="rounded-3xl border border-slate-800/80 bg-slate-950/70 p-5">
      <header className="mb-4">
        <h4 className="text-xl font-bold text-white">نشاط سريع</h4>
        <p className="mt-1 text-sm text-slate-400">نقاط تشخيص سريعة بدل الجداول الثقيلة.</p>
      </header>
      {trend.length ? (
        <div className="mb-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-3">
          <div className="mb-2 text-xs text-slate-400">اتجاه صافي الربح لآخر {trend.length} فترات متاحة</div>
          <div className="flex items-end gap-2">
            {trend.map((item) => {
              const raw = Number(item.net ?? 0);
              const height = Math.max(18, Math.round((Math.abs(raw) / maxNet) * 56));
              return (
                <div key={item.period} className="flex-1">
                  <div className="flex h-16 items-end">
                    <div className={`w-full rounded-t-md ${raw >= 0 ? 'bg-emerald-500/70' : 'bg-rose-500/70'}`} style={{ height }} />
                  </div>
                  <div className="mt-2 text-center text-[11px] text-slate-500">{item.period}</div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
      <TableShell headers={['المؤشر', 'القيمة']} rows={rows} emptyText="لا توجد بيانات نشاط." />
    </section>
  );
}
