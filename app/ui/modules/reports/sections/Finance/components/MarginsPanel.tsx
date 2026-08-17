import { StatGrid } from '../../../../common/ModuleShell';
import type { FinanceOverview } from '../../../../../../shared/types/ipc';

type Props = { finance?: FinanceOverview };

export function MarginsPanel({ finance }: Props) {
  return (
    <section className="rounded-3xl border border-slate-800/80 bg-slate-950/70 p-5">
      <header className="mb-4">
        <h4 className="text-xl font-bold text-white">الهوامش والنسب</h4>
        <p className="mt-1 text-sm text-slate-400">قراءة سريعة للربحية وكفاءة الإنفاق.</p>
      </header>
      <StatGrid items={[
        { label: 'متوسط الفاتورة', value: finance?.averageInvoice ?? 0 },
        { label: 'هامش الربح الإجمالي', value: `${finance?.grossMarginPct ?? 0}%` },
        { label: 'هامش الربح الصافي', value: `${finance?.netMarginPct ?? 0}%` },
        { label: 'نسبة المصروفات', value: `${finance?.expenseRatioPct ?? 0}%` },
        { label: 'نسبة العمولات', value: `${finance?.commissionRatioPct ?? 0}%` },
        { label: 'أرصدة العملاء', value: finance?.customerReceivables ?? 0 },
        { label: 'أرصدة الموردين', value: finance?.supplierPayables ?? 0 },
        { label: 'صافي التدفق النقدي', value: finance?.netCashFlow ?? 0 }
      ]} />
    </section>
  );
}
