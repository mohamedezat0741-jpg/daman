import { StatGrid, TableShell, formatMoney } from '../../common/ModuleShell';
import type { FinanceOverview, ReportsOverview } from '../../../../shared/types/ipc.js';
import { SectionTitle } from '../shared.js';

type Props = {
  overview?: ReportsOverview;
  finance?: FinanceOverview;
};

export default function OverviewSection({ overview, finance }: Props) {
  return (
    <>
      <StatGrid items={[
        { label: 'عدد الفواتير', value: overview?.salesCount ?? 0 },
        { label: 'إجمالي المبيعات', value: formatMoney(overview?.salesTotal ?? 0) },
        { label: 'إجمالي المرتجعات', value: formatMoney(overview?.returnsTotal ?? 0) },
        { label: 'صافي البيع', value: formatMoney(overview?.netSales ?? 0) },
        { label: 'إجمالي المصروفات', value: formatMoney(overview?.expensesTotal ?? 0) },
        { label: 'إجمالي العمولات', value: formatMoney(overview?.commissionsTotal ?? 0) },
        { label: 'محصل الصيانة', value: formatMoney(overview?.repairPaymentsTotal ?? 0) },
        { label: 'الصافي التشغيلي', value: formatMoney(overview?.netOperational ?? 0) }
      ]} />

      <div className="mb-5 rounded-2xl border border-slate-800 bg-slate-950/40 p-4">
        <SectionTitle>الملخص المالي الاحترافي</SectionTitle>
        <StatGrid items={[
          { label: 'إجمالي المشتريات', value: formatMoney(finance?.purchasesTotal ?? 0) },
          { label: 'مرتجعات الموردين', value: formatMoney(finance?.supplierReturnsTotal ?? 0) },
          { label: 'تكلفة البضاعة التقديرية', value: formatMoney(finance?.inventoryCostEstimate ?? 0) },
          { label: 'إجمالي الربح', value: formatMoney(finance?.grossProfit ?? 0) },
          { label: 'صافي الربح', value: formatMoney(finance?.netProfit ?? 0) },
          { label: 'التدفق النقدي الداخل', value: formatMoney(finance?.cashInflows ?? 0) },
          { label: 'التدفق النقدي الخارج', value: formatMoney(finance?.cashOutflows ?? 0) },
          { label: 'صافي التدفق النقدي', value: formatMoney(finance?.netCashFlow ?? 0) }
        ]} />
      </div>

      <div className="mb-5 rounded-2xl border border-slate-800 bg-slate-950/40 p-4">
        <SectionTitle>مؤشرات الجدوى التشغيلية</SectionTitle>
        <StatGrid items={[
          { label: 'متوسط الفاتورة', value: formatMoney(finance?.averageInvoice ?? 0) },
          { label: 'هامش الربح الإجمالي', value: `${finance?.grossMarginPct ?? 0}%` },
          { label: 'هامش الربح الصافي', value: `${finance?.netMarginPct ?? 0}%` },
          { label: 'نسبة المصروفات', value: `${finance?.expenseRatioPct ?? 0}%` },
          { label: 'نسبة العمولات', value: `${finance?.commissionRatioPct ?? 0}%` },
          { label: 'الحد التشغيلي التقريبي', value: formatMoney(finance?.operatingBreakevenSales ?? 0) },
          { label: 'أرصدة العملاء', value: formatMoney(finance?.customerReceivables ?? 0) },
          { label: 'أرصدة الموردين', value: formatMoney(finance?.supplierPayables ?? 0) }
        ]} />
      </div>

      <div className="mb-5 grid gap-4 xl:grid-cols-2">
        <TableShell headers={['الأرصدة', 'القيمة']} emptyText="لا توجد بيانات" rows={[
          ['أرصدة العملاء', formatMoney(overview?.customerBalanceTotal ?? 0)],
          ['أرصدة الموردين', formatMoney(overview?.supplierBalanceTotal ?? 0)],
          ['أرصدة المحافظ', formatMoney(overview?.walletBalanceTotal ?? 0)],
          ['رصيد الخزن', formatMoney(overview?.cashboxBalanceTotal ?? 0)],
          ['رصيد الخزنة الرئيسية', formatMoney(overview?.mainCashboxBalanceTotal ?? 0)],
          ['مستحقات الصيانة', formatMoney(overview?.repairsOutstandingTotal ?? 0)]
        ]} />
        <TableShell headers={['وسيلة الدفع', 'الإجمالي']} emptyText="لا توجد دفعات بعد" rows={(overview?.paymentMethods ?? []).map((row) => [row.method, formatMoney(row.total)])} />
      </div>
    </>
  );
}
