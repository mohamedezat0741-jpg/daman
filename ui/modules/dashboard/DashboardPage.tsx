import type { DashboardSummary } from '../../../shared/types/ipc.js';
import { useQuery } from '@tanstack/react-query';

function formatMoney(value: number) {
  return new Intl.NumberFormat('ar-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 2 }).format(value);
}

export function DashboardPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard-summary'],
    queryFn: async () => {
      const result = await window.daman.getDashboardSummary();
      if (!result.ok) throw new Error(result.error);
      return result.data as DashboardSummary;
    }
  });

  const cards = [
    ['مبيعات اليوم', formatMoney(data?.todaySalesTotal ?? 0)],
    ['مرتجعات اليوم', formatMoney(data?.todayReturnsTotal ?? 0)],
    ['مصروفات اليوم', formatMoney(data?.todayExpensesTotal ?? 0)],
    ['صافي اليوم التشغيلي', formatMoney(data?.todayNetOperational ?? 0)],
    ['عدد الفواتير', String(data?.todayInvoicesCount ?? 0)],
    ['تنبيهات المخزون', String(data?.lowStockCount ?? 0)],
    ['أرصدة المحافظ', formatMoney(data?.walletBalanceTotal ?? 0)],
    ['رصيد الخزن', formatMoney(data?.cashboxBalanceTotal ?? 0)],
    ['رصيد الخزنة الرئيسية', formatMoney(data?.mainCashboxBalanceTotal ?? 0)],
    ['أرصدة العملاء', formatMoney(data?.customerBalanceTotal ?? 0)]
  ];

  return (
    <div className="space-y-6">
      <header>
        <h2 className="text-3xl font-bold">لوحة التحكم</h2>
        <p className="mt-2 text-slate-400">قراءة تشغيلية سريعة من القاعدة المحلية: بيع ومرتجع ومصروفات وأرصدة في مكان واحد.</p>
      </header>

      {isLoading && <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">جارٍ تحميل المؤشرات...</div>}
      {error && <div className="rounded-2xl border border-rose-700 bg-rose-950/40 p-5 text-rose-200">{(error as Error).message}</div>}

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        {cards.map(([title, value]) => (
          <div key={title} className="rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow">
            <div className="text-sm text-slate-400">{title}</div>
            <div className="mt-2 text-2xl font-bold">{value}</div>
          </div>
        ))}
      </section>

      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-xl font-bold">آخر الفواتير</h3>
          <span className="text-sm text-slate-400">{data?.recentSales?.length ?? 0} عنصر</span>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="text-slate-400">
              <tr>
                <th className="px-3 py-2 text-right">رقم الفاتورة</th>
                <th className="px-3 py-2 text-right">التاريخ</th>
                <th className="px-3 py-2 text-right">الإجمالي</th>
              </tr>
            </thead>
            <tbody>
              {(data?.recentSales ?? []).map((sale) => (
                <tr key={sale.invoiceNo} className="border-t border-slate-800">
                  <td className="px-3 py-2 font-mono">{sale.invoiceNo}</td>
                  <td className="px-3 py-2">{new Date(sale.createdAt).toLocaleString('ar-EG')}</td>
                  <td className="px-3 py-2">{formatMoney(sale.total)}</td>
                </tr>
              ))}
              {!data?.recentSales?.length && !isLoading && (
                <tr>
                  <td colSpan={3} className="px-3 py-8 text-center text-slate-500">لا توجد مبيعات بعد. شغّل db:seed ثم ابدأ البيع.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
