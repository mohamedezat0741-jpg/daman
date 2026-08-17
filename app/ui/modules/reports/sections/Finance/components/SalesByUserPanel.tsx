import { TableShell, formatMoney } from '../../../../common/ModuleShell';
import type { FinanceOverview } from '../../../../../../shared/types/ipc';

type Props = { finance?: FinanceOverview };

export function SalesByUserPanel({ finance }: Props) {
  const rows = (finance?.salesByUser ?? []).map((row) => [row.userName, String(row.invoices), formatMoney(row.total)]);
  return (
    <section className="rounded-3xl border border-slate-800/80 bg-slate-950/70 p-5">
      <header className="mb-4">
        <h4 className="text-xl font-bold text-white">المبيعات حسب المستخدم</h4>
        <p className="mt-1 text-sm text-slate-400">من يحقق الفواتير والتحصيل خلال الفترة.</p>
      </header>
      <TableShell headers={['المستخدم', 'عدد الفواتير', 'الإجمالي']} rows={rows} emptyText="لا توجد مبيعات بحسب المستخدمين." />
    </section>
  );
}
