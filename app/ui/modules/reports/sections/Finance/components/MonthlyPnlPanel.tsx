import { TableShell, formatMoney } from '../../../../common/ModuleShell';
import type { FinanceOverview } from '../../../../../../shared/types/ipc';

type Props = { finance?: FinanceOverview };

export function MonthlyPnlPanel({ finance }: Props) {
  const rows = (finance?.monthlyPnl ?? []).map((row) => [
    row.period,
    formatMoney(row.netSales),
    formatMoney(row.cost),
    formatMoney(row.expenses),
    formatMoney(row.net)
  ]);
  return (
    <section className="rounded-3xl border border-slate-800/80 bg-slate-950/70 p-5">
      <header className="mb-4">
        <h4 className="text-xl font-bold text-white">الربح والخسارة حسب الفترة</h4>
        <p className="mt-1 text-sm text-slate-400">مقارنة شهرية مختصرة بدل تكديس كل شيء في صفحة واحدة.</p>
      </header>
      <TableShell headers={['الفترة', 'صافي المبيعات', 'التكلفة', 'المصروفات', 'الصافي']} rows={rows} emptyText="لا توجد بيانات شهرية." />
    </section>
  );
}
