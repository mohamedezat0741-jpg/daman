import type { FinanceOverview, ReportDrilldownMetric, ReportsOverview } from '../../../../../shared/types/ipc.js';
import { KpiGrid } from './components/KpiGrid';
import { TopProductsPanel } from './components/TopProductsPanel';
import { LowStockPanel } from './components/LowStockPanel';
import { CashStatusPanel } from './components/CashStatusPanel';
import { RecentActivityPanel } from './components/RecentActivityPanel';
import { OperationalAlertsPanel } from './components/OperationalAlertsPanel';

type Props = {
  overview?: ReportsOverview;
  finance?: FinanceOverview;
  previousOverview?: ReportsOverview;
  previousFinance?: FinanceOverview;
  selectedDrilldownMetric?: ReportDrilldownMetric;
  onOpenDrilldown?: (metric: ReportDrilldownMetric) => void;
};

export default function ExecutiveSection({ overview, finance, previousOverview, previousFinance, onOpenDrilldown, selectedDrilldownMetric }: Props) {
  return (
    <div className="space-y-6">
      <KpiGrid overview={overview} finance={finance} previousOverview={previousOverview} selectedMetric={selectedDrilldownMetric} onOpenDrilldown={onOpenDrilldown} />
      <div className="grid gap-6 xl:grid-cols-3">
        <TopProductsPanel finance={finance} />
        <LowStockPanel overview={overview} />
        <CashStatusPanel overview={overview} finance={finance} />
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <RecentActivityPanel overview={overview} finance={finance} />
        <OperationalAlertsPanel overview={overview} finance={finance} />
      </div>
    </div>
  );
}
