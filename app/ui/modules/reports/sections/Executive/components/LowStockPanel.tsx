import { TableShell, formatMoney } from '../../../../common/ModuleShell';
import type { ReportsOverview } from '../../../../../../shared/types/ipc';

type Props = { overview?: ReportsOverview };

export function LowStockPanel({ overview }: Props) {
  const rows = [
    ['إجمالي أرصدة العملاء', formatMoney(overview?.customerBalanceTotal ?? 0)],
    ['إجمالي أرصدة الموردين', formatMoney(overview?.supplierBalanceTotal ?? 0)],
    ['رصيد المحافظ', formatMoney(overview?.walletBalanceTotal ?? 0)],
    ['رصيد الخزن', formatMoney(overview?.cashboxBalanceTotal ?? 0)],
    ['رصيد الخزنة الرئيسية', formatMoney(overview?.mainCashboxBalanceTotal ?? 0)],
    ['مستحقات الصيانة', formatMoney(overview?.repairsOutstandingTotal ?? 0)]
  ];
  const quickSummary = [
    { label: 'العملاء', value: formatMoney(overview?.customerBalanceTotal ?? 0) },
    { label: 'الموردون', value: formatMoney(overview?.supplierBalanceTotal ?? 0) },
    { label: 'الصيانة المفتوحة', value: formatMoney(overview?.repairsOutstandingTotal ?? 0) }
  ];

  return (
    <section className="rounded-3xl border border-slate-800/80 bg-slate-950/70 p-5">
      <header className="mb-4">
        <h4 className="text-xl font-bold text-white">تنبيهات الأرصدة</h4>
        <p className="mt-1 text-sm text-slate-400">لمحات سريعة على الأرصدة والالتزامات المهمة.</p>
      </header>
      <div className="mb-4 grid gap-2 sm:grid-cols-3">
        {quickSummary.map((item) => (
          <div key={item.label} className="rounded-2xl border border-slate-800 bg-slate-900/60 px-3 py-2">
            <div className="text-[11px] text-slate-500">{item.label}</div>
            <div className="mt-1 text-sm font-semibold text-slate-100">{item.value}</div>
          </div>
        ))}
      </div>
      <TableShell headers={['المؤشر', 'القيمة']} rows={rows} emptyText="لا توجد بيانات لعرضها." />
    </section>
  );
}
