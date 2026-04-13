import { TableShell, formatMoney } from '../../common/ModuleShell';
import type { FinanceOverview } from '../../../../shared/types/ipc.js';
import type { DetailGroup } from '../shared.js';
import { formatDifference, SectionTitle } from '../shared.js';

type Props = {
  detailGroups: Array<[string, DetailGroup]>;
  finance?: FinanceOverview;
};

export default function DrilldownsSection({ detailGroups, finance }: Props) {
  return (
    <div className="mb-5 grid gap-4 xl:grid-cols-2">
      <div className="rounded-2xl border border-slate-800 bg-slate-950/40 p-4">
        <SectionTitle>تفصيل المسارات</SectionTitle>
        <div className="grid gap-4">
          {detailGroups.map(([key, group]) => (
            <div key={key} className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-slate-100">{group.bucket?.label ?? key}</div>
                  <div className="text-xs text-slate-400">الفرق الحالي: {formatDifference(group.bucket?.difference ?? 0)}</div>
                </div>
                <div className={`rounded-full px-3 py-1 text-xs font-semibold ${group.bucket?.ok ? 'bg-emerald-950 text-emerald-200' : 'bg-amber-950 text-amber-200'}`}>
                  {group.bucket?.ok ? 'متطابق' : 'محتاج تشخيص'}
                </div>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <TableShell headers={['المتوقع', 'القيمة']} rows={group.expected.map((item) => [item.label, formatMoney(item.amount)])} emptyText="لا يوجد" />
                <TableShell headers={['الفعلي', 'القيمة']} rows={group.actual.map((item) => [item.label, formatMoney(item.amount)])} emptyText="لا يوجد" />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-4">
        <TableShell
          headers={['بند المصروف', 'الإجمالي']}
          emptyText="لا توجد مصروفات مصنفة"
          rows={(finance?.expenseBreakdown ?? []).map((row) => [row.categoryName, formatMoney(row.total)])}
        />
        <TableShell
          headers={['المستخدم', 'عدد الفواتير', 'الإجمالي']}
          emptyText="لا توجد مبيعات مسجلة"
          rows={(finance?.salesByUser ?? []).map((row) => [row.userName, row.invoices, formatMoney(row.total)])}
        />
        <TableShell
          headers={['الصنف', 'الكمية', 'الإيراد', 'التكلفة', 'الربح التقديري']}
          emptyText="لا توجد بيانات ربحية"
          rows={(finance?.profitabilityByProduct ?? []).map((row) => [row.name, row.qty, formatMoney(row.revenue), formatMoney(row.estimatedCost), formatMoney(row.estimatedProfit)])}
        />
        <TableShell
          headers={['الفترة', 'المبيعات', 'المرتجعات', 'صافي البيع', 'التكلفة', 'إجمالي الربح', 'المصروفات', 'الصافي']}
          emptyText="لا توجد بيانات شهرية"
          rows={(finance?.monthlyPnl ?? []).map((row) => [row.period, formatMoney(row.sales), formatMoney(row.returns), formatMoney(row.netSales), formatMoney(row.cost), formatMoney(row.gross), formatMoney(row.expenses), formatMoney(row.net)])}
        />
      </div>
    </div>
  );
}
