import { useQuery } from '@tanstack/react-query';
import type { MainCashboxOverview, MainCashboxRow } from '../../../shared/types/ipc';
import { ModuleShell, StatGrid, TableShell, formatMoney } from '../common/ModuleShell';

function ensureOk<T>(result: { ok: boolean; data?: T; error?: string }) {
  if (!result.ok) throw new Error(result.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

export function MainCashboxPage() {
  const { data } = useQuery<MainCashboxOverview>({ queryKey: ['main-cashbox-overview'], queryFn: async () => ensureOk<MainCashboxOverview>(await window.daman.getMainCashboxOverview()) });

  const total = (data?.mainCashboxes ?? []).reduce((sum, item) => sum + Number(item.balance ?? 0), 0);

  return (
    <ModuleShell title="الخزنة الرئيسية" subtitle="متابعة الأرصدة المركزية والتحويلات الواردة من خزن الفروع.">
      <StatGrid items={[
        { label: 'عدد الخزن الرئيسية', value: data?.mainCashboxes.length ?? 0 },
        { label: 'الرصيد الإجمالي', value: formatMoney(total) },
        { label: 'آخر عملية', value: data?.transfers[0]?.refType ?? '—' },
        { label: 'عدد التحويلات', value: data?.transfers.length ?? 0 }
      ]} />
      <div className="mb-5">
        <h3 className="mb-3 text-lg font-bold">الأرصدة</h3>
        <TableShell headers={['الخزنة', 'الكود', 'الرصيد', 'عدد الحركات']} emptyText="لا توجد خزنة رئيسية" rows={(data?.mainCashboxes ?? []).map((row: MainCashboxRow) => [row.name, row.code, formatMoney(row.balance ?? 0), row.transactionsCount])} />
      </div>
      <h3 className="mb-3 text-lg font-bold">التحويلات الأخيرة</h3>
      <TableShell headers={['الخزنة', 'الاتجاه', 'القيمة', 'المرجع', 'الملاحظة', 'التاريخ']} emptyText="لا توجد تحويلات" rows={(data?.transfers ?? []).map((row) => [row.mainCashboxName, row.direction === 'in' ? 'وارد' : 'صادر', formatMoney(row.amount), row.refType, row.note ?? '—', row.createdAt])} />
    </ModuleShell>
  );
}
