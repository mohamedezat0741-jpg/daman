import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAuth } from '../../auth/AuthContext';
import type { CashboxOverview, CashboxMovementRow, CashboxRow, MainCashboxOverview, CashboxReconciliationRow } from '../../../shared/types/ipc';
import { ModuleShell, StatGrid, TableShell, formatMoney, formatDateTime } from '../common/ModuleShell'
import { CashboxTransactionTable } from '../common/CashboxTransactionTable'
import { StaffSessionHeader } from '../common/StaffSessionHeader'

function ensureOk<T>(result: { ok: boolean; data?: T; error?: string }) {
  if (!result.ok) throw new Error(result.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

type CashboxTab = 'overview' | 'transfer' | 'ledger' | 'settlement';

const tabs: Array<{ key: CashboxTab; label: string; hint: string }> = [
  { key: 'overview', label: 'نظرة عامة', hint: 'رصيد ومخاطر' },
  { key: 'transfer', label: 'ترحيل النقدية', hint: 'فرعية → رئيسية' },
  { key: 'ledger', label: 'سجل الحركات', hint: 'Audit يومي' },
  { key: 'settlement', label: 'تسوية الدرج', hint: 'فعلي مقابل متوقع' }
];

function Card({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-slate-800 bg-slate-950/75 p-4 shadow-lg shadow-black/10 ${className}`}>
      <h3 className="mb-3 text-lg font-bold text-slate-100">{title}</h3>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-2 block text-xs text-slate-400">{label}</span>
      {children}
    </label>
  );
}

function inputClass(extra = '') {
  return `w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500 ${extra}`;
}

function directionPill(direction: CashboxMovementRow['direction']) {
  return (
    <span className={`rounded-full px-2 py-1 text-xs font-bold ${direction === 'in' ? 'bg-emerald-500/10 text-emerald-300' : 'bg-amber-500/10 text-amber-300'}`}>
      {direction === 'in' ? 'داخل' : 'خارج'}
    </span>
  );
}


function reconciliationStatusPill(status: string) {
  const normalized = String(status || '').toLowerCase();
  const label = normalized === 'balanced' ? 'متوازن' : normalized === 'overage' ? 'زيادة' : normalized === 'shortage' ? 'عجز' : status || 'غير محدد';
  const tone = normalized === 'balanced'
    ? 'bg-emerald-500/10 text-emerald-300'
    : normalized === 'overage'
      ? 'bg-amber-500/10 text-amber-300'
      : normalized === 'shortage'
        ? 'bg-rose-500/10 text-rose-300'
        : 'bg-slate-700/60 text-slate-300';
  return <span className={`rounded-full px-2 py-1 text-xs font-bold ${tone}`}>{label}</span>;
}

function cashboxState(row: CashboxRow) {
  const balance = Number(row.balance ?? 0);
  if (balance < 0) return <span className="rounded-full bg-rose-500/10 px-2 py-1 text-xs font-bold text-rose-300">سالب</span>;
  if (balance === 0) return <span className="rounded-full bg-slate-700/60 px-2 py-1 text-xs font-bold text-slate-300">صفر</span>;
  return <span className="rounded-full bg-emerald-500/10 px-2 py-1 text-xs font-bold text-emerald-300">نشط</span>;
}

export function CashboxPage() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const actorUserId = session?.user.id ?? '';
  const [activeTab, setActiveTab] = useState<CashboxTab>('overview');
  const [sourceCashboxId, setSourceCashboxId] = useState('');
  const [mainCashboxId, setMainCashboxId] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [status, setStatus] = useState('');
  const [actualAmount, setActualAmount] = useState('');
  const [settlementNote, setSettlementNote] = useState('');

  const { data } = useQuery<CashboxOverview>({
    queryKey: ['cashbox-overview'],
    queryFn: async () => ensureOk<CashboxOverview>(await window.daman.getCashboxOverview())
  });

  const { data: mainData } = useQuery<MainCashboxOverview>({
    queryKey: ['main-cashbox-overview'],
    queryFn: async () => ensureOk<MainCashboxOverview>(await window.daman.getMainCashboxOverview())
  });

  const { data: staffContexts } = useQuery<any[]>({
    queryKey: ['cashbox-active-staff-contexts'],
    queryFn: async () => ensureOk<any[]>(await window.daman.listSalesStaffContexts())
  });

  const cashboxes = data?.cashboxes ?? [];
  const movements = data?.movements ?? [];
  const reconciliations = data?.reconciliations ?? [];
  const mainCashboxes = mainData?.mainCashboxes ?? [];
  const activeCashboxContexts = useMemo(() => (staffContexts ?? []).filter((ctx) => ctx?.canHandleCash && ctx?.cashboxId), [staffContexts]);
  const autoSourceCashboxId = activeCashboxContexts.length === 1 ? String(activeCashboxContexts[0].cashboxId) : '';
  const effectiveSourceCashboxId = sourceCashboxId || autoSourceCashboxId || cashboxes[0]?.id || '';
  const selectedSource = cashboxes.find((row) => row.id === effectiveSourceCashboxId) ?? cashboxes[0];
  const selectedMain = mainCashboxes.find((row) => row.id === (mainCashboxId || mainCashboxes[0]?.id)) ?? mainCashboxes[0];
  const activeCashboxContext = activeCashboxContexts.find((ctx) => ctx.cashboxId === effectiveSourceCashboxId) ?? null;

  useEffect(() => {
    if (!sourceCashboxId && autoSourceCashboxId) setSourceCashboxId(autoSourceCashboxId);
  }, [sourceCashboxId, autoSourceCashboxId]);
  const totals = cashboxes.reduce((sum, item) => sum + Number(item.balance ?? 0), 0);
  const todayKey = new Date().toISOString().slice(0, 10);
  const todayMovements = movements.filter((row) => String(row.createdAt).startsWith(todayKey));
  const todayIn = todayMovements.filter((row) => row.direction === 'in').reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
  const todayOut = todayMovements.filter((row) => row.direction === 'out').reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
  const negativeCount = useMemo(() => cashboxes.filter((row) => Number(row.balance ?? 0) < 0).length, [cashboxes]);
  const expectedAmount = Number(selectedSource?.balance ?? 0);
  const actual = Number(actualAmount || 0);
  const difference = actualAmount ? actual - expectedAmount : 0;

  const transfer = useMutation({
    mutationFn: async () => ensureOk(await window.daman.transferToMainCashbox({
      sourceCashboxId: effectiveSourceCashboxId,
      mainCashboxId: mainCashboxId || mainCashboxes[0]?.id,
      transferDirection: 'branch_to_main',
      amount: Number(amount),
      note,
      userId: actorUserId
    })),
    onSuccess: () => {
      setAmount('');
      setNote('');
      setStatus('تم ترحيل النقدية إلى الخزنة الرئيسية');
      void queryClient.invalidateQueries({ queryKey: ['cashbox-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['main-cashbox-overview'] });
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const reconcile = useMutation({
    mutationFn: async () => ensureOk(await window.daman.reconcileCashbox({
      cashboxId: effectiveSourceCashboxId,
      actualAmount: Number(actualAmount),
      expectedAmount,
      reason: settlementNote,
      userId: actorUserId
    })),
    onSuccess: (result) => {
      setActualAmount('');
      setSettlementNote('');
      setStatus(`تم حفظ التسوية بقيد Journal: ${result?.reconciliationId ?? ''}`);
      setActiveTab('settlement');
      void queryClient.invalidateQueries({ queryKey: ['cashbox-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['main-cashbox-overview'] });
    },
    onError: (error) => setStatus((error as Error).message)
  });

  const submitReconciliation = () => {
    if (!effectiveSourceCashboxId) {
      setStatus('اختر خزنة للتسوية أولًا');
      return;
    }
    if (actualAmount === '') {
      setStatus('اكتب الرصيد الفعلي المعدود');
      return;
    }
    if (difference !== 0 && !settlementNote.trim()) {
      setStatus('سبب الفرق مطلوب قبل حفظ التسوية');
      return;
    }
    reconcile.mutate();
  };

  const submitTransfer = () => {
    const value = Number(amount);
    if (!effectiveSourceCashboxId) {
      setStatus('اختر خزنة يومية أولًا');
      return;
    }
    if (!(mainCashboxId || mainCashboxes[0]?.id)) {
      setStatus('لا توجد خزنة رئيسية متاحة');
      return;
    }
    if (!value || value <= 0) {
      setStatus('قيمة التحويل يجب أن تكون أكبر من صفر');
      return;
    }
    if (selectedSource && value > Number(selectedSource.balance ?? 0)) {
      setStatus('قيمة التحويل أكبر من رصيد الخزنة اليومية. ده خطر ومرفوض.');
      return;
    }
    transfer.mutate();
  };

  return (
    <ModuleShell title="الخزنة اليومية" subtitle="مركز تشغيل النقد اليومي: أرصدة الخزن، ترحيل للرئيسية، سجل حركات، وتسوية محسوبة بدل الصفحة الفارغة القديمة.">
      <StaffSessionHeader mode="cashbox" cashboxId={effectiveSourceCashboxId || undefined} />
      <div className="mb-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`rounded-2xl border p-4 text-right transition ${activeTab === tab.key ? 'border-emerald-500/60 bg-emerald-950/30 text-white' : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-600'}`}
          >
            <div className="text-base font-bold">{tab.label}</div>
            <div className="mt-1 text-xs text-slate-500">{tab.hint}</div>
          </button>
        ))}
      </div>

      {activeTab === 'overview' ? (
        <>
          <StatGrid items={[
            { label: 'عدد الخزن اليومية', value: cashboxes.length },
            { label: 'إجمالي النقد الحالي', value: formatMoney(totals) },
            { label: 'داخل اليوم', value: formatMoney(todayIn) },
            { label: 'تنبيهات', value: negativeCount ? `${negativeCount} خزنة سالبة` : 'مستقر' }
          ]} />
          <div className="grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
            <Card title="أرصدة الخزن اليومية">
              <TableShell headers={['الخزنة', 'الكود', 'الرصيد', 'الحركات', 'الحالة']} emptyText="لا توجد خزن" rows={cashboxes.map((row: CashboxRow) => [row.name, row.code, formatMoney(row.balance ?? 0), row.transactionsCount, cashboxState(row)])} />
            </Card>
            <Card title="قراءة تشغيلية">
              <div className="space-y-3 text-sm text-slate-300">
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">آخر حركة: <span className="font-bold text-emerald-300">{movements[0]?.refType ?? 'لا توجد'}</span></div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">خارج اليوم: <span className="font-bold text-amber-300">{formatMoney(todayOut)}</span></div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">الخزنة اليومية مكان التشغيل فقط. التكديس الطويل هنا غلط؛ لازم تترحل للرئيسية في نهاية اليوم.</div>
              </div>
            </Card>
          </div>
        </>
      ) : null}

      {activeTab === 'transfer' ? (
        <div className="grid gap-4 xl:grid-cols-[0.85fr_1.15fr]">
          <Card title="ترحيل نقدية للرئيسية">
            <div className="grid gap-3">
              <div className="rounded-xl border border-emerald-500/20 bg-emerald-950/20 p-3 text-xs text-emerald-100">
                {activeCashboxContext
                  ? <>الموظف المسؤول تلقائيًا: <span className="font-bold">{activeCashboxContext.staffName}</span> — {activeCashboxContext.cashboxName}</>
                  : activeCashboxContexts.length > 1
                    ? 'يوجد أكثر من موظف نشط. اختر الخزنة المطلوبة للتحديد.'
                    : 'لا يوجد موظف نشط مربوط بخزنة. افتح Workforce وشغّل موظفًا أولًا.'}
              </div>
              <Field label="الخزنة اليومية المصدر">
                <select className={inputClass()} value={effectiveSourceCashboxId} onChange={(event) => setSourceCashboxId(event.target.value)}>
                  <option value="">الخزنة الافتراضية</option>
                  {cashboxes.map((row) => <option key={row.id} value={row.id}>{row.name} — {formatMoney(row.balance ?? 0)}</option>)}
                </select>
              </Field>
              <Field label="الخزنة الرئيسية المستقبلة">
                <select className={inputClass()} value={mainCashboxId} onChange={(event) => setMainCashboxId(event.target.value)}>
                  <option value="">الرئيسية الافتراضية</option>
                  {mainCashboxes.map((row) => <option key={row.id} value={row.id}>{row.name} — {formatMoney(row.balance ?? 0)}</option>)}
                </select>
              </Field>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                  <div className="text-xs text-slate-500">المتاح في المصدر</div>
                  <div className="mt-2 font-bold text-emerald-300">{formatMoney(selectedSource?.balance ?? 0)}</div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                  <div className="text-xs text-slate-500">رصيد الرئيسية قبل التحويل</div>
                  <div className="mt-2 font-bold text-cyan-300">{formatMoney(selectedMain?.balance ?? 0)}</div>
                </div>
              </div>
              <Field label="قيمة التحويل">
                <input className={inputClass()} inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0.00" />
              </Field>
              <Field label="مرجع / ملاحظة">
                <input className={inputClass()} value={note} onChange={(event) => setNote(event.target.value)} placeholder="مثال: إقفال نقدية الوردية" />
              </Field>
              <button onClick={submitTransfer} disabled={transfer.isPending} className="rounded-xl bg-emerald-600 px-4 py-3 font-bold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60">
                {transfer.isPending ? 'جارٍ الترحيل...' : 'ترحيل للرئيسية'}
              </button>
              {status ? <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 text-sm text-slate-300">{status}</div> : null}
            </div>
          </Card>
          <Card title="آخر حركات الترحيل والخزنة">
            <CashboxTransactionTable
              title="آخر حركات الترحيل والخزنة"
              rows={movements.slice(0, 8)}
              balancesByCashboxName={Object.fromEntries(cashboxes.map((row) => [row.name, Number(row.balance ?? 0)]))}
              maxRows={8}
            />
          </Card>
        </div>
      ) : null}

      {activeTab === 'ledger' ? (
        <Card title="سجل الحركات اليومي">
          <div className="mb-3 grid gap-3 md:grid-cols-4">
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm"><div className="text-slate-500">عدد الحركات</div><div className="mt-1 font-bold text-emerald-300">{movements.length}</div></div>
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm"><div className="text-slate-500">داخل الخزنة</div><div className="mt-1 font-bold text-emerald-300">{formatMoney(movements.filter((row) => row.direction === 'in').reduce((sum, row) => sum + Number(row.amount ?? 0), 0))}</div></div>
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm"><div className="text-slate-500">خارج الخزنة</div><div className="mt-1 font-bold text-amber-300">{formatMoney(movements.filter((row) => row.direction === 'out').reduce((sum, row) => sum + Number(row.amount ?? 0), 0))}</div></div>
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm"><div className="text-slate-500">آخر مرجع</div><div className="mt-1 font-bold text-slate-100">{movements[0]?.refType ?? '—'}</div></div>
          </div>
          <CashboxTransactionTable
            title="سجل الحركات اليومي"
            rows={movements}
            balancesByCashboxName={Object.fromEntries(cashboxes.map((row) => [row.name, Number(row.balance ?? 0)]))}
          />
        </Card>
      ) : null}

      {activeTab === 'settlement' ? (
        <div className="grid gap-4 xl:grid-cols-[0.85fr_1.15fr]">
          <Card title="تسوية خزنة يومية">
            <div className="grid gap-3">
              <Field label="الخزنة">
                <select className={inputClass()} value={sourceCashboxId} onChange={(event) => setSourceCashboxId(event.target.value)}>
                  <option value="">الخزنة الافتراضية</option>
                  {cashboxes.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
                </select>
              </Field>
              <div className="grid gap-3 md:grid-cols-3">
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3"><div className="text-xs text-slate-500">المتوقع</div><div className="mt-2 font-bold text-emerald-300">{formatMoney(expectedAmount)}</div></div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3"><div className="text-xs text-slate-500">الفعلي</div><div className="mt-2 font-bold text-slate-100">{actualAmount ? formatMoney(actual) : '—'}</div></div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3"><div className="text-xs text-slate-500">الفرق</div><div className={`mt-2 font-bold ${difference === 0 ? 'text-emerald-300' : difference > 0 ? 'text-amber-300' : 'text-rose-300'}`}>{actualAmount ? formatMoney(difference) : '—'}</div></div>
              </div>
              <Field label="الرصيد الفعلي المعدود">
                <input className={inputClass()} inputMode="decimal" value={actualAmount} onChange={(event) => setActualAmount(event.target.value)} placeholder="اكتب النقد المعدود" />
              </Field>
              <Field label="ملاحظة التسوية">
                <textarea className={inputClass('min-h-24 resize-none')} value={settlementNote} onChange={(event) => setSettlementNote(event.target.value)} placeholder="سبب الفرق أو ملاحظة الإقفال" />
              </Field>
              <button onClick={submitReconciliation} disabled={reconcile.isPending} className="rounded-xl bg-emerald-600 px-4 py-3 font-bold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60">{reconcile.isPending ? 'جارٍ حفظ التسوية...' : 'حفظ التسوية بقيد Journal'}</button>
            </div>
          </Card>
          <Card title="آخر التسويات المحفوظة">
            <TableShell
              headers={['الخزنة', 'المتوقع', 'الفعلي', 'الفرق', 'الحالة', 'Journal', 'السبب', 'التاريخ']}
              emptyText="لا توجد تسويات محفوظة"
              rows={reconciliations.map((row: CashboxReconciliationRow) => [
                row.cashboxName,
                formatMoney(row.expectedAmount),
                formatMoney(row.actualAmount),
                formatMoney(row.differenceAmount),
                reconciliationStatusPill(row.status),
                row.journalId ? 'مسجل' : 'بدون فرق',
                row.reason ?? '—',
                formatDateTime(row.createdAt)
              ])}
            />
          </Card>
        </div>
      ) : null}
    </ModuleShell>
  );
}
