import { useNavigate } from 'react-router-dom';
import { TableShell, formatMoney } from '../../../../common/ModuleShell';
import type { FinanceOverview } from '../../../../../../shared/types/ipc';

type Props = { finance?: FinanceOverview };

export function ExpenseBreakdownPanel({ finance }: Props) {
  const navigate = useNavigate();
  const rows = (finance?.expenseBreakdown ?? []).map((row) => [row.categoryName, formatMoney(row.total)]);

  return (
    <section className="rounded-3xl border border-slate-800/80 bg-slate-950/70 p-5">
      <header className="mb-4">
        <h4 className="text-xl font-bold text-white">تفصيل المصروفات</h4>
        <p className="mt-1 text-sm text-slate-400">أين يذهب الإنفاق التشغيلي.</p>
      </header>
      <TableShell headers={['البند', 'الإجمالي']} rows={rows} emptyText="لا توجد مصروفات مصنفة." />
      <div className="mt-4 text-right">
        <button type="button" className="rounded-2xl border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-semibold text-slate-100 transition hover:border-amber-500 hover:bg-slate-800" onClick={() => navigate('/expenses')}>
          افتح سجل المصروفات
        </button>
      </div>
    </section>
  );
}
