import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ModuleShell, StatGrid, TableShell, formatMoney } from '../common/ModuleShell';

export function TerminalsPage() {
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [provider, setProvider] = useState('Fawry');
  const [status, setStatus] = useState('');

  const { data } = useQuery({ queryKey: ['terminals'], queryFn: async () => {
    const result = await window.daman.listTerminals();
    if (!result.ok) throw new Error(result.error);
    return result.data as Array<{ code: string; name: string; provider: string; isActive: number; paymentsCount: number; paymentsTotal: number }>;
  }});

  const createTerminal = useMutation({ mutationFn: async () => {
    const result = await window.daman.createTerminal({ code, name, provider, actorUserId: 'user-admin' });
    if (!result.ok) throw new Error(result.error);
    return result.data;
  }, onSuccess: () => {
    setCode('');
    setName('');
    setProvider('Fawry');
    setStatus('تمت إضافة الماكينة');
    void queryClient.invalidateQueries({ queryKey: ['terminals'] });
    void queryClient.invalidateQueries({ queryKey: ['pos-bootstrap'] });
  }, onError: (error) => setStatus((error as Error).message) });

  const rows = data ?? [];
  return (
    <ModuleShell title="ترمينالات البطاقات" subtitle="إدارة أجهزة البطاقات المستخدمة كوسيلة سداد داخل الفواتير فقط. هذا القسم منفصل تمامًا عن خدمات الماكينات الخاصة بالرصيد والخدمات وتسويات المندوب.">
      <StatGrid items={[
        { label: 'عدد الماكينات', value: rows.length },
        { label: 'إجمالي المحصل عبر البطاقات', value: formatMoney(rows.reduce((sum, row) => sum + row.paymentsTotal, 0)) },
        { label: 'الماكينات النشطة', value: rows.filter((row) => row.isActive).length },
        { label: 'حالة النموذج', value: createTerminal.isPending ? 'جارٍ الحفظ' : 'جاهز' }
      ]} />
      <div className="mb-5 grid gap-3 rounded-2xl border border-slate-800 bg-slate-950 p-4 md:grid-cols-4">
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الكود" value={code} onChange={(e) => setCode(e.target.value)} />
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الاسم" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="المزود" value={provider} onChange={(e) => setProvider(e.target.value)} />
        <button onClick={() => createTerminal.mutate()} className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-500">إضافة ماكينة</button>
      </div>
      {status && <div className="mb-4 rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm text-slate-300">{status}</div>}
      <TableShell headers={['الكود', 'الاسم', 'المزود', 'الحالة', 'عدد العمليات', 'الإجمالي']} emptyText="لا توجد ماكينات" rows={rows.map((row) => [row.code, row.name, row.provider, row.isActive ? 'نشطة' : 'موقوفة', row.paymentsCount, formatMoney(row.paymentsTotal)])} />
    </ModuleShell>
  );
}
