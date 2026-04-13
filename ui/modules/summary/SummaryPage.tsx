import { useQuery } from '@tanstack/react-query';
import { ModuleShell, StatGrid, TableShell, formatMoney } from '../common/ModuleShell';

export function SummaryPage() {
  const { data, isLoading, error } = useQuery({ queryKey: ['summary'], queryFn: async () => {
    const result = await window.daman.getSummaryOverview();
    if (!result.ok) throw new Error(result.error);
    return result.data as {
      modules: Record<string, { count: number }>;
      financial: Record<string, number>;
      consistency: {
        allConsistent: boolean;
        mismatchCount: number;
        buckets: Array<{ label: string; expected: number; actual: number; difference: number; ok: boolean }>;
      };
    };
  }});

  const stats = Object.entries(data?.modules ?? {}).map(([key, value]) => ({ label: key, value: value.count }));
  const financialRows = [
    ['إجمالي المبيعات', formatMoney(data?.financial?.salesTotal ?? 0)],
    ['إجمالي المرتجعات', formatMoney(data?.financial?.returnsTotal ?? 0)],
    ['إجمالي المصروفات', formatMoney(data?.financial?.expensesTotal ?? 0)],
    ['محصل الصيانة', formatMoney(data?.financial?.repairPaymentsTotal ?? 0)],
    ['أرصدة المحافظ', formatMoney(data?.financial?.walletBalanceTotal ?? 0)],
    ['رصيد الخزن', formatMoney(data?.financial?.cashboxBalanceTotal ?? 0)],
    ['رصيد الخزنة الرئيسية', formatMoney(data?.financial?.mainCashboxBalanceTotal ?? 0)]
  ];

  return (
    <ModuleShell title="الملخص" subtitle="قراءة سريعة لحجم البيانات والمؤشرات المالية الأساسية داخل النسخة الحالية.">
      {isLoading && <div className="mb-5 rounded-xl border border-slate-800 bg-slate-950 p-4 text-slate-400">جارٍ تحميل الملخص...</div>}
      {error && <div className="mb-5 rounded-xl border border-rose-700 bg-rose-950/40 p-4 text-rose-200">{(error as Error).message}</div>}
      <StatGrid items={stats} />
      <TableShell headers={['المؤشر المالي', 'القيمة']} rows={financialRows.map((row) => [row[0], row[1]])} emptyText="لا توجد بيانات مالية بعد" />
      <div className={`mt-5 rounded-xl border p-4 ${data?.consistency?.allConsistent ? 'border-emerald-700 bg-emerald-950/30 text-emerald-200' : 'border-amber-700 bg-amber-950/30 text-amber-100'}`}>
        {data?.consistency?.allConsistent
          ? 'الاتساق المالي الأساسي سليم.'
          : `يوجد ${data?.consistency?.mismatchCount ?? 0} مسار مالي يحتاج مراجعة.`}
      </div>
    </ModuleShell>
  );
}
