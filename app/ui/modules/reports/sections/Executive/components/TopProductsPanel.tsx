import { TableShell, formatMoney } from '../../../../common/ModuleShell';
import type { FinanceOverview } from '../../../../../../shared/types/ipc';

type Props = { finance?: FinanceOverview };

export function TopProductsPanel({ finance }: Props) {
  const rows = (finance?.highestProfitProducts ?? []).slice(0, 5).map((item) => [
    item.name,
    String(item.netSoldQty),
    formatMoney(item.revenue),
    formatMoney(item.netProfit)
  ]);

  return (
    <section className="rounded-3xl border border-slate-800/80 bg-slate-950/70 p-5">
      <header className="mb-4">
        <h4 className="text-xl font-bold text-white">أفضل الأصناف</h4>
        <p className="mt-1 text-sm text-slate-400">الأصناف الأعلى صافي ربح خلال الفترة الحالية.</p>
      </header>
      <TableShell headers={['الصنف', 'الكمية', 'الإيراد', 'صافي الربح']} rows={rows} emptyText="لا توجد بيانات أصناف حالياً." />
    </section>
  );
}
