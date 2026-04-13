import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import type { CashboxOverview, CashboxRow } from '../../../shared/types/ipc';
import { ModuleShell, StatGrid, TableShell, formatMoney } from '../common/ModuleShell';

function ensureOk<T>(result: { ok: boolean; data?: T; error?: string }) {
  if (!result.ok) throw new Error(result.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

export function CashboxPage() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const actorUserId = session?.user.id ?? '';
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [status, setStatus] = useState('');

  const { data } = useQuery<CashboxOverview>({ queryKey: ['cashbox-overview'], queryFn: async () => ensureOk<CashboxOverview>(await window.daman.getCashboxOverview()) });

  const transfer = useMutation({ mutationFn: async () => ensureOk(await window.daman.transferToMainCashbox({ sourceCashboxId: 'cashbox-main', mainCashboxId: 'cashbox-hq', amount: Number(amount), note, userId: actorUserId })), onSuccess: () => {
    setAmount('');
    setNote('');
    setStatus('تم ترحيل النقدية إلى الخزنة الرئيسية');
    void queryClient.invalidateQueries({ queryKey: ['cashbox-overview'] });
    void queryClient.invalidateQueries({ queryKey: ['main-cashbox-overview'] });
  }, onError: (error) => setStatus((error as Error).message) });

  const totals = (data?.cashboxes ?? []).reduce((sum, item) => sum + Number(item.balance ?? 0), 0);

  return (
    <ModuleShell title="الخزنة" subtitle="أرصدة الخزن اليومية وحركاتها مع تحويل للخزنة الرئيسية.">
      <StatGrid items={[
        { label: 'عدد الخزن', value: data?.cashboxes.length ?? 0 },
        { label: 'الرصيد الحالي', value: formatMoney(totals) },
        { label: 'آخر حركة', value: data?.movements[0]?.refType ?? '—' },
        { label: 'حالة التحويل', value: transfer.isPending ? 'جارٍ التحويل' : 'جاهز' }
      ]} />
      <div className="mb-5 grid gap-3 rounded-2xl border border-slate-800 bg-slate-950 p-4 md:grid-cols-[180px_1fr_180px]">
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="قيمة التحويل" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="ملاحظة" value={note} onChange={(e) => setNote(e.target.value)} />
        <button onClick={() => transfer.mutate()} className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-500">تحويل للرئيسية</button>
      </div>
      {status && <div className="mb-4 rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm text-slate-300">{status}</div>}
      <div className="mb-5">
        <h3 className="mb-3 text-lg font-bold">أرصدة الخزن</h3>
        <TableShell headers={['الخزنة', 'الكود', 'الرصيد', 'عدد الحركات']} emptyText="لا توجد خزن" rows={(data?.cashboxes ?? []).map((row: CashboxRow) => [row.name, row.code, formatMoney(row.balance ?? 0), row.transactionsCount])} />
      </div>
      <h3 className="mb-3 text-lg font-bold">آخر الحركات</h3>
      <TableShell headers={['الخزنة', 'الاتجاه', 'القيمة', 'المرجع', 'الملاحظة', 'التاريخ']} emptyText="لا توجد حركات" rows={(data?.movements ?? []).map((row) => [row.cashboxName, row.direction === 'in' ? 'داخل' : 'خارج', formatMoney(row.amount), row.refType, row.note ?? '—', row.createdAt])} />
    </ModuleShell>
  );
}
