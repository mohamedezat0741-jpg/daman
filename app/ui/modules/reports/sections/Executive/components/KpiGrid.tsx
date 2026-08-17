import { formatMoney } from '../../../../common/ModuleShell';
import { KpiCard } from './KpiCard';
import type { FinanceOverview, ReportDrilldownMetric, ReportsOverview } from '../../../../../../shared/types/ipc.js';
import { formatMetricDelta } from '../../../report-metric.utils.js';

type Props = {
  overview?: ReportsOverview;
  finance?: FinanceOverview;
  previousOverview?: ReportsOverview;
  selectedMetric?: ReportDrilldownMetric;
  onOpenDrilldown?: (metric: ReportDrilldownMetric) => void;
};

export function KpiGrid({ overview, finance, previousOverview, selectedMetric, onOpenDrilldown }: Props) {
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      <KpiCard title="إجمالي المبيعات" value={formatMoney(overview?.salesTotal ?? 0)} hint="حجم الفواتير خلال الفترة" comparison={formatMetricDelta(overview?.salesTotal ?? 0, previousOverview?.salesTotal, { format: 'currency', higherIsBetter: true })} active={selectedMetric === 'sales'} onClick={() => onOpenDrilldown?.('sales')} />
      <KpiCard title="إجمالي المرتجعات" value={formatMoney(overview?.returnsTotal ?? 0)} hint="المبالغ الخارجة بسبب المرتجع" comparison={formatMetricDelta(overview?.returnsTotal ?? 0, previousOverview?.returnsTotal, { format: 'currency', higherIsBetter: false })} active={selectedMetric === 'differences'} onClick={() => onOpenDrilldown?.('differences')} />
      <KpiCard title="صافي المبيعات" value={formatMoney(overview?.netSales ?? 0)} hint="بعد خصم المرتجعات" comparison={formatMetricDelta(overview?.netSales ?? 0, previousOverview?.netSales, { format: 'currency', higherIsBetter: true })} active={selectedMetric === 'net_sales'} onClick={() => onOpenDrilldown?.('net_sales')} />
      <KpiCard title="المصروفات" value={formatMoney(overview?.expensesTotal ?? 0)} hint="إجمالي المصروفات التشغيلية" comparison={formatMetricDelta(overview?.expensesTotal ?? 0, previousOverview?.expensesTotal, { format: 'currency', higherIsBetter: false })} active={selectedMetric === 'expenses'} onClick={() => onOpenDrilldown?.('expenses')} />
      <KpiCard title="صافي التشغيل" value={formatMoney(overview?.netOperational ?? 0)} hint="صافي سريع لاتخاذ القرار" comparison={formatMetricDelta(overview?.netOperational ?? 0, previousOverview?.netOperational, { format: 'currency', higherIsBetter: true })} />
      <KpiCard title="عدد الفواتير" value={String(overview?.salesCount ?? 0)} hint={`متوسط الفاتورة ${formatMoney(finance?.averageInvoice ?? 0)}`} comparison={formatMetricDelta(overview?.salesCount ?? 0, previousOverview?.salesCount, { format: 'number', fractionDigits: 0, higherIsBetter: true })} />
    </div>
  );
}
