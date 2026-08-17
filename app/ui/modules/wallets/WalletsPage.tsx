import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useAuth } from '@ui/auth/AuthContext';
import type { WalletsOverview } from '@shared/types/ipc';
import { ModuleShell, StatGrid, TableShell, formatMoney, formatDateTime } from '../common/ModuleShell'

export function WalletsPage() {
  const queryClient = useQueryClient();
  const [sourceWalletId, setSourceWalletId] = useState('');
  const [targetWalletId, setTargetWalletId] = useState('');
  const [amount, setAmount] = useState('0');
  const [feeAmount, setFeeAmount] = useState('0');
  const [referenceCode, setReferenceCode] = useState('');
  const [status, setStatus] = useState('');
  const { session } = useAuth();
  const actorUserId = session?.user?.id ?? '';

  const { data } = useQuery({ queryKey: ['wallets'], queryFn: async () => {
    const result = await window.daman.listWallets();
    if (!result.ok) throw new Error(result.error);
    return result.data as WalletsOverview;
  }});

  const transfer = useMutation({ mutationFn: async () => {
    if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
    const result = await window.daman.transferWallets({ sourceWalletId, targetWalletId, amount: Number(amount), feeAmount: Number(feeAmount), referenceCode, actorUserId });
    if (!result.ok) throw new Error(result.error);
    return result.data;
  }, onSuccess: () => {
    setAmount('0');
    setFeeAmount('0');
    setReferenceCode('');
    setStatus('تم تنفيذ التحويل بين المحافظ');
    void queryClient.invalidateQueries({ queryKey: ['wallets'] });
  }, onError: (error) => setStatus((error as Error).message) });

  const wallets = data?.wallets ?? [];
  const transfers = data?.transfers ?? [];
  return (
    <ModuleShell title="تحويلات المحافظ الداخلية" subtitle="إدارة التحويل بين محافظ الرصيد الداخلية داخل النظام. هذا القسم مستقل عن المحافظ الإلكترونية الخاصة بالسحب والإيداع النقدي، ومستقل أيضًا عن سداد الفواتير.">
      <StatGrid items={[
        { label: 'عدد المحافظ', value: wallets.length },
        { label: 'إجمالي الرصيد', value: formatMoney(wallets.reduce((sum, row) => sum + row.balance, 0)) },
        { label: 'عدد الحركات', value: transfers.length },
        { label: 'حالة النموذج', value: transfer.isPending ? 'جارٍ التنفيذ' : 'جاهز' }
      ]} />
      <div className="mb-5 grid gap-3 rounded-2xl border border-slate-800 bg-slate-950 p-4 md:grid-cols-5">
        <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={sourceWalletId} onChange={(e) => setSourceWalletId(e.target.value)}>
          <option value="">المحفظة المصدر</option>
          {wallets.map((wallet) => <option key={wallet.id} value={wallet.id}>{wallet.name}</option>)}
        </select>
        <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={targetWalletId} onChange={(e) => setTargetWalletId(e.target.value)}>
          <option value="">المحفظة الهدف</option>
          {wallets.map((wallet) => <option key={wallet.id} value={wallet.id}>{wallet.name}</option>)}
        </select>
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="القيمة" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الرسوم" value={feeAmount} onChange={(e) => setFeeAmount(e.target.value)} />
        <button onClick={() => transfer.mutate()} className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-500">تحويل</button>
      </div>
      <div className="mb-5">
        <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="رقم المرجع / العملية" value={referenceCode} onChange={(e) => setReferenceCode(e.target.value)} />
      </div>
      {status && <div className="mb-4 rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm text-slate-300">{status}</div>}
      <div className="mb-5">
        <h3 className="mb-3 text-lg font-bold">المحافظ</h3>
        <TableShell headers={['الكود', 'الاسم', 'المزود', 'الرصيد', 'عدد الحركات']} emptyText="لا توجد محافظ" rows={wallets.map((row) => [row.code, row.name, row.provider, formatMoney(row.balance), row.transactionsCount])} />
      </div>
      <h3 className="mb-3 text-lg font-bold">آخر الحركات</h3>
      <TableShell headers={['المحفظة', 'الاتجاه', 'القيمة', 'الرسوم', 'الصافي', 'المرجع', 'النوع', 'التاريخ']} emptyText="لا توجد حركات" rows={transfers.map((row) => [row.walletName, row.direction, formatMoney(row.amount), formatMoney(row.feeAmount ?? 0), formatMoney(row.netAmount ?? 0), row.referenceCode ?? '—', row.refType, formatDateTime(row.createdAt)])} />
    </ModuleShell>
  );
}
