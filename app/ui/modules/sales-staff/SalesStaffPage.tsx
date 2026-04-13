import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useAuth } from '@ui/auth/AuthContext';
import type { SalesStaffRow } from '@shared/types/ipc';
import { ModuleShell, StatGrid, TableShell, formatMoney } from '../common/ModuleShell';

export function SalesStaffPage() {
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [commissionRate, setCommissionRate] = useState('2.5');
  const [monthlyTarget, setMonthlyTarget] = useState('200000');
  const [status, setStatus] = useState('');
  const { session } = useAuth();
  const actorUserId = session?.user?.id ?? '';

  const { data } = useQuery({ queryKey: ['sales-staff'], queryFn: async () => {
    const result = await window.daman.listSalesStaff();
    if (!result.ok) throw new Error(result.error);
    return result.data as SalesStaffRow[];
  }});

  const createStaff = useMutation({ mutationFn: async () => {
    if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
    const result = await window.daman.createSalesStaff({ code, fullName, phone, commissionRate: Number(commissionRate), monthlyTarget: Number(monthlyTarget), actorUserId });
    if (!result.ok) throw new Error(result.error);
    return result.data;
  }, onSuccess: () => {
    setCode('');
    setFullName('');
    setPhone('');
    setStatus('تمت إضافة مندوب المبيعات');
    void queryClient.invalidateQueries({ queryKey: ['sales-staff'] });
    void queryClient.invalidateQueries({ queryKey: ['pos-bootstrap'] });
  }, onError: (error) => setStatus((error as Error).message) });

  const totals = (data ?? []).reduce((acc, row) => {
    acc.sales += Number(row.salesTotal ?? 0);
    acc.commissions += Number(row.commissionsTotal ?? 0);
    return acc;
  }, { sales: 0, commissions: 0 });

  return (
    <ModuleShell title="السيلز ستاف" subtitle="إدارة مندوبي البيع والعمولات وربطهم بالمبيعات.">
      <StatGrid items={[
        { label: 'عدد المندوبين', value: data?.length ?? 0 },
        { label: 'إجمالي المبيعات', value: formatMoney(totals.sales) },
        { label: 'إجمالي العمولات', value: formatMoney(totals.commissions) },
        { label: 'حالة النموذج', value: createStaff.isPending ? 'جارٍ الحفظ' : 'جاهز' }
      ]} />
      <div className="mb-5 grid gap-3 rounded-2xl border border-slate-800 bg-slate-950 p-4 md:grid-cols-5">
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الكود" value={code} onChange={(e) => setCode(e.target.value)} />
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الاسم" value={fullName} onChange={(e) => setFullName(e.target.value)} />
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الهاتف" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="نسبة العمولة" value={commissionRate} onChange={(e) => setCommissionRate(e.target.value)} />
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الهدف الشهري" value={monthlyTarget} onChange={(e) => setMonthlyTarget(e.target.value)} />
      </div>
      <div className="mb-5 flex justify-end">
        <button onClick={() => createStaff.mutate()} className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-500">إضافة مندوب</button>
      </div>
      {status && <div className="mb-4 rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm text-slate-300">{status}</div>}
      <TableShell headers={['الكود', 'الاسم', 'العمولة', 'الهدف', 'المبيعات', 'العمولات', 'الحالة']} emptyText="لا يوجد مندوبون" rows={(data ?? []).map((row) => [row.code, row.fullName, `${row.commissionRate}%`, formatMoney(row.monthlyTarget), formatMoney(row.salesTotal ?? 0), formatMoney(row.commissionsTotal ?? 0), row.isActive ? 'نشط' : 'موقوف'])} />
    </ModuleShell>
  );
}
