import { formatMoney } from '../../../../common/ModuleShell';
import type { FinanceOverview } from '../../../../../../shared/types/ipc';
import { KpiCard } from '../../Executive/components/KpiCard';
import { formatMetricDelta } from '../../../report-metric.utils.js';

type Props = { finance?: FinanceOverview; previousFinance?: FinanceOverview };

export function FinanceKpiGrid({ finance, previousFinance }: Props) {
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      <KpiCard title="إجمالي المشتريات" value={formatMoney(finance?.purchasesTotal ?? 0)} comparison={formatMetricDelta(finance?.purchasesTotal ?? 0, previousFinance?.purchasesTotal, { format: 'currency', higherIsBetter: false })} />
      <KpiCard title="مرتجعات الموردين" value={formatMoney(finance?.supplierReturnsTotal ?? 0)} comparison={formatMetricDelta(finance?.supplierReturnsTotal ?? 0, previousFinance?.supplierReturnsTotal, { format: 'currency', higherIsBetter: true })} />
      <KpiCard title="تكلفة البضاعة التقديرية" value={formatMoney(finance?.inventoryCostEstimate ?? 0)} comparison={formatMetricDelta(finance?.inventoryCostEstimate ?? 0, previousFinance?.inventoryCostEstimate, { format: 'currency', higherIsBetter: false })} />
      <KpiCard title="إجمالي الربح" value={formatMoney(finance?.grossProfit ?? 0)} comparison={formatMetricDelta(finance?.grossProfit ?? 0, previousFinance?.grossProfit, { format: 'currency', higherIsBetter: true })} />
      <KpiCard title="صافي الربح" value={formatMoney(finance?.netProfit ?? 0)} comparison={formatMetricDelta(finance?.netProfit ?? 0, previousFinance?.netProfit, { format: 'currency', higherIsBetter: true })} />
      <KpiCard title="حد التشغيل التقريبي" value={formatMoney(finance?.operatingBreakevenSales ?? 0)} comparison={formatMetricDelta(finance?.operatingBreakevenSales ?? 0, previousFinance?.operatingBreakevenSales, { format: 'currency', higherIsBetter: false })} />
    </div>
  );
}
