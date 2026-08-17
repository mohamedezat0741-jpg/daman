import { useNavigate } from 'react-router-dom';
import { AlertPanel, StatGrid, formatMoney } from '../../../../common/ModuleShell';
import type { FinanceOverview, ReportsOverview } from '../../../../../../shared/types/ipc';

type Props = { overview?: ReportsOverview; finance?: FinanceOverview };

export function CashStatusPanel({ overview, finance }: Props) {
  const navigate = useNavigate();

  return (
    <section className="rounded-3xl border border-slate-800/80 bg-slate-950/70 p-5">
      <header className="mb-4">
        <h4 className="text-xl font-bold text-white">الحالة النقدية</h4>
        <p className="mt-1 text-sm text-slate-400">ما يدخل ويخرج وما يتبقى من سيولة تشغيلية.</p>
      </header>
      <StatGrid items={[
        { label: 'التدفق الداخل', value: formatMoney(finance?.cashInflows ?? 0) },
        { label: 'التدفق الخارج', value: formatMoney(finance?.cashOutflows ?? 0) },
        { label: 'صافي التدفق', value: formatMoney(finance?.netCashFlow ?? 0) },
        { label: 'رصيد الخزنة الرئيسية', value: formatMoney(overview?.mainCashboxBalanceTotal ?? 0) }
      ]} />
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="rounded-2xl border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-semibold text-slate-100 transition hover:border-emerald-500 hover:bg-slate-800" onClick={() => navigate('/drawer-settlement')}>
          فتح تسوية درج
        </button>
        <button type="button" className="rounded-2xl border border-slate-700 bg-slate-900 px-4 py-2 text-sm font-semibold text-slate-100 transition hover:border-amber-500 hover:bg-slate-800" onClick={() => navigate('/expenses')}>
          تسجيل مصروف
        </button>
      </div>
      <AlertPanel tone={(finance?.netCashFlow ?? 0) >= 0 ? 'success' : 'warning'}>
        {(finance?.netCashFlow ?? 0) >= 0 ? 'صافي التدفق النقدي موجب حاليًا.' : 'صافي التدفق النقدي سالب ويحتاج مراجعة المصروفات والتحصيل.'}
      </AlertPanel>
    </section>
  );
}
