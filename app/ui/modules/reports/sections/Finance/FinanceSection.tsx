import type { FinanceOverview } from '../../../../shared/types/ipc';
import { FinanceKpiGrid } from './components/FinanceKpiGrid';
import { ExpenseBreakdownPanel } from './components/ExpenseBreakdownPanel';
import { SalesByUserPanel } from './components/SalesByUserPanel';
import { MarginsPanel } from './components/MarginsPanel';
import { MonthlyPnlPanel } from './components/MonthlyPnlPanel';
import { ControlSnapshotPanel } from './components/ControlSnapshotPanel';

type Props = { finance?: FinanceOverview; previousFinance?: FinanceOverview };

export default function FinanceSection({ finance, previousFinance }: Props) {
  return (
    <div className="space-y-6">
      <FinanceKpiGrid finance={finance} previousFinance={previousFinance} />
      <div className="grid gap-6 xl:grid-cols-2">
        <ExpenseBreakdownPanel finance={finance} />
        <SalesByUserPanel finance={finance} />
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <MarginsPanel finance={finance} />
        <ControlSnapshotPanel finance={finance} />
      </div>
      <MonthlyPnlPanel finance={finance} />
    </div>
  );
}
