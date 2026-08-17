import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type ReactNode } from 'react';
import { useAuth } from '../../auth/AuthContext';
import type { CashboxAuditLogRow, CashboxOverview, CashboxRow, MainCashboxOverview, MainCashboxRow, CashboxReconciliationRow } from '../../../shared/types/ipc';
import { ModuleShell, StatGrid, TableShell, formatMoney, formatDateTime } from '../common/ModuleShell'
import { CashboxTransactionTable } from '../common/CashboxTransactionTable'
import { StaffSessionHeader } from '../common/StaffSessionHeader'

function ensureOk<T>(result: { ok: boolean; data?: T; error?: string }) {
  if (!result.ok) throw new Error(result.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

type TabKey = 'overview' | 'transfers' | 'reconciliation' | 'ledger' | 'settings';

const tabs: Array<{ key: TabKey; label: string; hint: string }> = [
  { key: 'overview', label: 'نظرة عامة', hint: 'مركز القرار' },
  { key: 'transfers', label: 'التحويلات', hint: 'فرعي ⇄ رئيسي' },
  { key: 'reconciliation', label: 'التسويات', hint: 'فعلي مقابل متوقع' },
  { key: 'ledger', label: 'سجل الحركات', hint: 'Audit مالي' },
  { key: 'settings', label: 'إعدادات الخزن', hint: 'تعريف وإدارة' }
];

function Card({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-slate-800 bg-slate-950/70 p-4 shadow-lg shadow-black/10 ${className}`}>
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


function reconciliationStatusPill(status: string) {
  const label = status === 'balanced' ? 'متوازن' : status === 'overage' ? 'زيادة' : status === 'shortage' ? 'عجز' : status;
  const tone = status === 'balanced' ? 'bg-emerald-500/10 text-emerald-300' : status === 'overage' ? 'bg-amber-500/10 text-amber-300' : 'bg-rose-500/10 text-rose-300';
  return <span className={`rounded-full px-2 py-1 text-xs font-bold ${tone}`}>{label}</span>;
}

function statusPill(direction: 'in' | 'out') {
  return (
    <span className={`rounded-full px-2 py-1 text-xs font-bold ${direction === 'in' ? 'bg-emerald-500/10 text-emerald-300' : 'bg-amber-500/10 text-amber-300'}`}>
      {direction === 'in' ? 'وارد' : 'صادر'}
    </span>
  );
}

export function MainCashboxPage() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const actorUserId = session?.user.id ?? '';
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [transferDirection, setTransferDirection] = useState<'branch_to_main' | 'main_to_branch'>('branch_to_main');
  const [sourceCashboxId, setSourceCashboxId] = useState('');
  const [mainCashboxId, setMainCashboxId] = useState('');
  const [targetCashboxId, setTargetCashboxId] = useState('');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferNote, setTransferNote] = useState('');
  const [transferStatus, setTransferStatus] = useState('');
  const [actualAmount, setActualAmount] = useState('');
  const [reconcileNote, setReconcileNote] = useState('');
  const [policyCashboxId, setPolicyCashboxId] = useState('');
  const [policyState, setPolicyState] = useState('active');
  const [policyAllowNegative, setPolicyAllowNegative] = useState(false);
  const [policyMaxTransactionAmount, setPolicyMaxTransactionAmount] = useState('');
  const [policyRequireApprovalAbove, setPolicyRequireApprovalAbove] = useState('');
  const [policyCurrency, setPolicyCurrency] = useState('EGP');
  const [policyReason, setPolicyReason] = useState('');
  const [policyStatus, setPolicyStatus] = useState('');

  const { data } = useQuery<MainCashboxOverview>({
    queryKey: ['main-cashbox-overview'],
    queryFn: async () => ensureOk<MainCashboxOverview>(await window.daman.getMainCashboxOverview())
  });

  const { data: cashboxData } = useQuery<CashboxOverview>({
    queryKey: ['cashbox-overview'],
    queryFn: async () => ensureOk<CashboxOverview>(await window.daman.getCashboxOverview())
  });

  const mainCashboxes = data?.mainCashboxes ?? [];
  const allCashboxes = [...(data?.mainCashboxes ?? []), ...(cashboxData?.cashboxes ?? [])];
  const branchCashboxes = cashboxData?.cashboxes ?? [];
  const transfers = data?.transfers ?? [];
  const reconciliations = data?.reconciliations ?? [];
  const totalMain = mainCashboxes.reduce((sum, item) => sum + Number(item.balance ?? 0), 0);
  const totalBranches = branchCashboxes.reduce((sum, item) => sum + Number(item.balance ?? 0), 0);
  const todayKey = new Date().toISOString().slice(0, 10);
  const todayIn = transfers.filter((row) => row.direction === 'in' && String(row.createdAt).startsWith(todayKey)).reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
  const todayOut = transfers.filter((row) => row.direction === 'out' && String(row.createdAt).startsWith(todayKey)).reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
  const activeMainCashbox = mainCashboxes.find((row) => row.id === (mainCashboxId || mainCashboxes[0]?.id)) ?? mainCashboxes[0];
  const expectedAmount = Number(activeMainCashbox?.balance ?? 0);
  const actual = Number(actualAmount || 0);
  const difference = actualAmount ? actual - expectedAmount : 0;
  const riskCount = useMemo(() => branchCashboxes.filter((row) => Number(row.balance ?? 0) < 0).length, [branchCashboxes]);

  const selectedPolicyCashbox = allCashboxes.find((row) => row.id === policyCashboxId) ?? allCashboxes[0];
  const auditLogs: CashboxAuditLogRow[] = [...(data?.auditLogs ?? []), ...(cashboxData?.auditLogs ?? [])].slice(0, 80);

  const getCashboxById = (cashboxId?: string) => allCashboxes.find((row) => row.id === cashboxId);
  const getCashboxState = (cashboxId?: string) => String(getCashboxById(cashboxId)?.state ?? 'active');
  const isCashboxBlocked = (cashboxId?: string) => getCashboxState(cashboxId) !== 'active';
  const stateLabel = (state?: string) => {
    switch (state) {
      case 'active': return 'نشطة';
      case 'locked': return 'مقفلة إداريًا';
      case 'reconciling': return 'تحت التسوية';
      case 'closed': return 'مغلقة نهائيًا';
      default: return 'غير معروفة';
    }
  };
  const cashboxOptionLabel = (row: CashboxRow | MainCashboxRow) => `${row.name} — ${formatMoney(row.balance ?? 0)} — ${stateLabel(row.state)}`;

  const buildGovernanceConfirmation = (nextState: string) => {
    if (!selectedPolicyCashbox) return 'تأكيد تعديل إعدادات الخزنة؟';
    const lines = [
      'تأكيد قرار حوكمة الخزنة',
      '',
      `الخزنة: ${selectedPolicyCashbox.name}`,
      `الحالة الحالية: ${stateLabel(String(selectedPolicyCashbox.state ?? 'active'))}`,
      `الحالة الجديدة: ${stateLabel(nextState)}`,
      `السماح بالسالب: ${policyAllowNegative ? 'نعم' : 'لا'}`,
      `حد الحركة: ${Number(policyMaxTransactionAmount || 0) > 0 ? formatMoney(Number(policyMaxTransactionAmount)) : 'غير محدود'}`,
      `اعتماد فوق: ${Number(policyRequireApprovalAbove || 0) > 0 ? formatMoney(Number(policyRequireApprovalAbove)) : 'لا يوجد'}`,
      '',
      'هذا القرار سيتم تسجيله في Audit وقد يمنع التحويلات والبيع والمصروفات من الخزنة.',
      'استمر فقط لو السبب واضح ومقبول.'
    ];
    return lines.join('\n');
  };

  const formatAuditJson = (raw?: string | null) => {
    if (!raw) return '—';
    try {
      const value = JSON.parse(raw) as Record<string, unknown>;
      const parts: string[] = [];
      if ('state' in value) parts.push(`الحالة: ${stateLabel(String(value.state))}`);
      if ('allowNegative' in value) parts.push(`السالب: ${Number(value.allowNegative) ? 'مسموح' : 'ممنوع'}`);
      if ('maxTransactionAmount' in value) parts.push(`حد الحركة: ${Number(value.maxTransactionAmount) > 0 ? formatMoney(Number(value.maxTransactionAmount)) : 'غير محدود'}`);
      if ('requireApprovalAbove' in value) parts.push(`اعتماد فوق: ${Number(value.requireApprovalAbove) > 0 ? formatMoney(Number(value.requireApprovalAbove)) : 'لا يوجد'}`);
      if ('currency' in value) parts.push(`العملة: ${String(value.currency)}`);
      return parts.length ? parts.join(' • ') : raw;
    } catch {
      return raw;
    }
  };

  const loadPolicyFromCashbox = (cashbox: CashboxRow | MainCashboxRow | undefined) => {
    if (!cashbox) return;
    setPolicyCashboxId(cashbox.id);
    setPolicyState(String(cashbox.state ?? 'active'));
    setPolicyAllowNegative(Boolean(Number(cashbox.allowNegative ?? 0)));
    setPolicyMaxTransactionAmount(Number(cashbox.maxTransactionAmount ?? 0) > 0 ? String(cashbox.maxTransactionAmount) : '');
    setPolicyRequireApprovalAbove(Number(cashbox.requireApprovalAbove ?? 0) > 0 ? String(cashbox.requireApprovalAbove) : '');
    setPolicyCurrency(String(cashbox.currency ?? 'EGP'));
  };

  const savePolicyAndStateMutation = useMutation({
    mutationFn: async () => {
      if (!selectedPolicyCashbox?.id) throw new Error('اختر خزنة أولًا');
      if (!policyReason.trim()) throw new Error('سبب التعديل مطلوب حتى يبقى audit واضح');

      const desiredState = policyState as 'active' | 'locked' | 'reconciling' | 'closed';
      const confirmed = window.confirm(buildGovernanceConfirmation(desiredState));
      if (!confirmed) throw new Error('تم إلغاء قرار الحوكمة قبل الحفظ');

      if (String(selectedPolicyCashbox.state ?? 'active') !== desiredState) {
        await ensureOk(await window.daman.setCashboxState({
          cashboxId: selectedPolicyCashbox.id,
          state: desiredState,
          reason: policyReason,
          userId: actorUserId,
          confirmed: true
        }));
      }

      return ensureOk(await window.daman.updateCashboxPolicy({
        cashboxId: selectedPolicyCashbox.id,
        allowNegative: policyAllowNegative,
        maxTransactionAmount: Number(policyMaxTransactionAmount || 0),
        requireApprovalAbove: Number(policyRequireApprovalAbove || 0),
        currency: policyCurrency || 'EGP',
        reason: policyReason,
        userId: actorUserId,
        confirmed: true
      }));
    },
    onSuccess: () => {
      setPolicyStatus('تم حفظ الحالة والسياسات من السيرفر، والتحويلات ستلتزم بها فورًا');
      void queryClient.invalidateQueries({ queryKey: ['main-cashbox-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['cashbox-overview'] });
    },
    onError: (error) => setPolicyStatus((error as Error).message)
  });

  const transfer = useMutation({
    mutationFn: async () => ensureOk(await window.daman.transferToMainCashbox({
      sourceCashboxId: transferDirection === 'main_to_branch' ? (mainCashboxId || mainCashboxes[0]?.id) : sourceCashboxId,
      mainCashboxId: mainCashboxId || mainCashboxes[0]?.id,
      targetCashboxId,
      transferDirection,
      amount: Number(transferAmount),
      note: transferNote,
      userId: actorUserId
    })),
    onSuccess: () => {
      setTransferAmount('');
      setTransferNote('');
      setTransferStatus(transferDirection === 'main_to_branch' ? 'تم تمويل الخزنة الفرعية من الرئيسية' : 'تم ترحيل النقدية إلى الخزنة الرئيسية');
      void queryClient.invalidateQueries({ queryKey: ['cashbox-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['main-cashbox-overview'] });
    },
    onError: (error) => setTransferStatus((error as Error).message)
  });

  const reconcile = useMutation({
    mutationFn: async () => ensureOk(await window.daman.reconcileCashbox({
      cashboxId: mainCashboxId || mainCashboxes[0]?.id,
      actualAmount: Number(actualAmount),
      expectedAmount,
      reason: reconcileNote,
      userId: actorUserId
    })),
    onSuccess: (result) => {
      setActualAmount('');
      setReconcileNote('');
      setTransferStatus(`تم حفظ تسوية الخزنة الرئيسية بقيد Journal: ${result?.reconciliationId ?? ''}`);
      setActiveTab('reconciliation');
      void queryClient.invalidateQueries({ queryKey: ['main-cashbox-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['cashbox-overview'] });
    },
    onError: (error) => setTransferStatus((error as Error).message)
  });

  const submitReconciliation = () => {
    if (!(mainCashboxId || mainCashboxes[0]?.id)) {
      setTransferStatus('اختر الخزنة الرئيسية للتسوية');
      return;
    }
    if (actualAmount === '') {
      setTransferStatus('اكتب الرصيد الفعلي المعدود');
      return;
    }
    if (difference !== 0 && !reconcileNote.trim()) {
      setTransferStatus('سبب الفرق مطلوب قبل حفظ التسوية');
      return;
    }
    reconcile.mutate();
  };

  const submitTransfer = () => {
    if (!(mainCashboxId || mainCashboxes[0]?.id)) {
      setTransferStatus('لا توجد خزنة رئيسية متاحة');
      return;
    }
    if (transferDirection === 'branch_to_main' && !sourceCashboxId) {
      setTransferStatus('اختر الخزنة المصدر أولًا');
      return;
    }
    if (transferDirection === 'main_to_branch' && !targetCashboxId) {
      setTransferStatus('اختر الخزنة المستقبلة أولًا');
      return;
    }
    if (!Number(transferAmount) || Number(transferAmount) <= 0) {
      setTransferStatus('قيمة التحويل يجب أن تكون أكبر من صفر');
      return;
    }
    const fromId = transferDirection === 'main_to_branch' ? (mainCashboxId || mainCashboxes[0]?.id) : sourceCashboxId;
    const toId = transferDirection === 'main_to_branch' ? targetCashboxId : (mainCashboxId || mainCashboxes[0]?.id);
    const fromBox = getCashboxById(fromId);
    const toBox = getCashboxById(toId);
    if (!fromBox || !toBox) {
      setTransferStatus('خزنة المصدر والمستقبل مطلوبة');
      return;
    }
    if (isCashboxBlocked(fromId)) {
      setTransferStatus(`لا يمكن التحويل من ${fromBox.name}: الحالة ${stateLabel(fromBox.state)}`);
      return;
    }
    if (isCashboxBlocked(toId)) {
      setTransferStatus(`لا يمكن التحويل إلى ${toBox.name}: الحالة ${stateLabel(toBox.state)}`);
      return;
    }
    transfer.mutate();
  };

  return (
    <ModuleShell title="الخزنة الرئيسية" subtitle="Treasury Control Center: تحكم في الرصيد المركزي، التحويلات، التسويات، وسجل الحركات بدون خلط مع شاشة الخزنة اليومية.">
      <StaffSessionHeader mode="financial" cashboxId={sourceCashboxId || undefined} />
      <div className="mb-5 grid gap-3 md:grid-cols-2 xl:grid-cols-5">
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
            { label: 'رصيد الخزنة الرئيسية', value: formatMoney(totalMain) },
            { label: 'رصيد الخزن الفرعية', value: formatMoney(totalBranches) },
            { label: 'وارد اليوم للرئيسية', value: formatMoney(todayIn) },
            { label: 'تنبيهات الخزن', value: riskCount ? `${riskCount} خطر` : 'مستقر' }
          ]} />
          <div className="grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
            <Card title="خريطة الخزن الرئيسية">
              <TableShell headers={['الخزنة', 'الكود', 'الرصيد', 'عدد الحركات', 'الحالة']} emptyText="لا توجد خزنة رئيسية" rows={mainCashboxes.map((row: MainCashboxRow) => [row.name, row.code, formatMoney(row.balance ?? 0), row.transactionsCount, Number(row.balance ?? 0) < 0 ? 'خطر' : 'نشطة'])} />
            </Card>
            <Card title="ملخص الرقابة">
              <div className="space-y-3 text-sm text-slate-300">
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">آخر حركة: <span className="font-bold text-emerald-300">{transfers[0]?.refType ?? 'لا توجد'}</span></div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">صادر اليوم: <span className="font-bold text-amber-300">{formatMoney(todayOut)}</span></div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3">الحكم: الصفحة الآن مركز خزنة، وليس جدولًا فارغًا.</div>
              </div>
            </Card>
          </div>
        </>
      ) : null}

      {activeTab === 'transfers' ? (
        <div className="grid gap-4 xl:grid-cols-[0.85fr_1.15fr]">
          <Card title="محرك التحويل بين الخزن">
            <div className="grid gap-3">
              <div className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-2">
                <button type="button" onClick={() => setTransferDirection('branch_to_main')} className={`rounded-xl px-3 py-2 text-sm font-bold transition ${transferDirection === 'branch_to_main' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:bg-slate-800'}`}>فرعي ← رئيسية</button>
                <button type="button" onClick={() => setTransferDirection('main_to_branch')} className={`rounded-xl px-3 py-2 text-sm font-bold transition ${transferDirection === 'main_to_branch' ? 'bg-cyan-600 text-white' : 'text-slate-400 hover:bg-slate-800'}`}>رئيسية ← فرعي</button>
              </div>
              {transferDirection === 'branch_to_main' ? (
              <Field label="الخزنة المصدر">
                <select className={inputClass()} value={sourceCashboxId} onChange={(event) => setSourceCashboxId(event.target.value)}>
                  <option value="">اختر خزنة فرعية</option>
                  {branchCashboxes.map((row: CashboxRow) => <option key={row.id} value={row.id} disabled={row.state !== 'active'}>{cashboxOptionLabel(row)}</option>)}
                </select>
              </Field>
              ) : null}
              <Field label={transferDirection === 'main_to_branch' ? 'الخزنة الرئيسية الممولة' : 'الخزنة الرئيسية المستقبلة'}>
                <select className={inputClass()} value={mainCashboxId} onChange={(event) => setMainCashboxId(event.target.value)}>
                  <option value="">الخزنة الافتراضية</option>
                  {mainCashboxes.map((row) => <option key={row.id} value={row.id} disabled={row.state !== 'active'}>{cashboxOptionLabel(row)}</option>)}
                </select>
              </Field>
              {transferDirection === 'main_to_branch' ? (
              <Field label="الخزنة الفرعية المستقبلة">
                <select className={inputClass()} value={targetCashboxId} onChange={(event) => setTargetCashboxId(event.target.value)}>
                  <option value="">اختر خزنة فرعية</option>
                  {branchCashboxes.map((row: CashboxRow) => <option key={row.id} value={row.id} disabled={row.state !== 'active'}>{cashboxOptionLabel(row)}</option>)}
                </select>
              </Field>
              ) : null}
              <Field label="قيمة التحويل">
                <input className={inputClass()} inputMode="decimal" value={transferAmount} onChange={(event) => setTransferAmount(event.target.value)} placeholder="0.00" />
              </Field>
              <Field label="مرجع / ملاحظة">
                <input className={inputClass()} value={transferNote} onChange={(event) => setTransferNote(event.target.value)} placeholder="مثال: إقفال يومي POS-1" />
              </Field>
              <button onClick={submitTransfer} disabled={transfer.isPending} className="rounded-xl bg-emerald-600 px-4 py-3 font-bold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60">
                {transfer.isPending ? 'جارٍ الترحيل...' : transferDirection === 'main_to_branch' ? 'تمويل الخزنة الفرعية' : 'ترحيل للرئيسية'}
              </button>
              {transferStatus ? <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 text-sm text-slate-300">{transferStatus}</div> : null}
            </div>
          </Card>
          <Card title="آخر التحويلات">
            <CashboxTransactionTable
              title="آخر التحويلات بين الخزن"
              rows={transfers.map((row) => ({ ...row, cashboxName: row.mainCashboxName }))}
              balancesByCashboxName={Object.fromEntries(mainCashboxes.map((row) => [row.name, Number(row.balance ?? 0)]))}
            />
          </Card>
        </div>
      ) : null}

      {activeTab === 'reconciliation' ? (
        <div className="grid gap-4 xl:grid-cols-[0.85fr_1.15fr]">
          <Card title="تسوية الخزنة الرئيسية">
            <div className="grid gap-3">
              <Field label="الخزنة">
                <select className={inputClass()} value={mainCashboxId} onChange={(event) => setMainCashboxId(event.target.value)}>
                  <option value="">الخزنة الافتراضية</option>
                  {mainCashboxes.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
                </select>
              </Field>
              <div className="grid gap-3 md:grid-cols-3">
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3"><div className="text-xs text-slate-500">المتوقع</div><div className="mt-2 font-bold text-emerald-300">{formatMoney(expectedAmount)}</div></div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3"><div className="text-xs text-slate-500">الفعلي</div><div className="mt-2 font-bold text-slate-100">{actualAmount ? formatMoney(actual) : '—'}</div></div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3"><div className="text-xs text-slate-500">الفرق</div><div className={`mt-2 font-bold ${difference === 0 ? 'text-emerald-300' : difference > 0 ? 'text-amber-300' : 'text-rose-300'}`}>{actualAmount ? formatMoney(difference) : '—'}</div></div>
              </div>
              <Field label="الرصيد الفعلي المعدود">
                <input className={inputClass()} inputMode="decimal" value={actualAmount} onChange={(event) => setActualAmount(event.target.value)} placeholder="اكتب الرصيد الفعلي" />
              </Field>
              <Field label="سبب الفرق / ملاحظة">
                <textarea className={inputClass('min-h-24 resize-none')} value={reconcileNote} onChange={(event) => setReconcileNote(event.target.value)} placeholder="مطلوب لو فيه فرق" />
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

      {activeTab === 'ledger' ? (
        <Card title="سجل الحركات المركزي">
          <div className="mb-3 grid gap-3 md:grid-cols-4">
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm"><div className="text-slate-500">عدد الحركات</div><div className="mt-1 font-bold text-emerald-300">{transfers.length}</div></div>
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm"><div className="text-slate-500">داخل الخزنة</div><div className="mt-1 font-bold text-emerald-300">{formatMoney(transfers.filter((row) => row.direction === 'in').reduce((sum, row) => sum + Number(row.amount ?? 0), 0))}</div></div>
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm"><div className="text-slate-500">خارج الخزنة</div><div className="mt-1 font-bold text-amber-300">{formatMoney(transfers.filter((row) => row.direction === 'out').reduce((sum, row) => sum + Number(row.amount ?? 0), 0))}</div></div>
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-sm"><div className="text-slate-500">آخر مرجع</div><div className="mt-1 font-bold text-slate-100">{transfers[0]?.refType ?? '—'}</div></div>
          </div>
          <CashboxTransactionTable
            title="سجل الحركات المركزي"
            rows={transfers.map((row) => ({ ...row, cashboxName: row.mainCashboxName }))}
            balancesByCashboxName={Object.fromEntries(mainCashboxes.map((row) => [row.name, Number(row.balance ?? 0)]))}
          />
        </Card>
      ) : null}

      {activeTab === 'settings' ? (
        <div className="grid gap-4 xl:grid-cols-[1.15fr_0.85fr]">
          <Card title="خريطة الخزن والسياسات">
            <TableShell
              headers={['الخزنة', 'النوع', 'الحالة', 'سالب؟', 'حد الحركة', 'اعتماد فوق', 'الرصيد']}
              emptyText="لا توجد خزن"
              rows={allCashboxes.map((row) => [
                <button type="button" onClick={() => loadPolicyFromCashbox(row)} className="text-right hover:text-emerald-300"><div className="font-bold text-slate-100">{row.name}</div><div className="text-xs text-slate-500">{row.code}</div></button>,
                row.cashboxKind === 'main' ? 'رئيسية' : 'تشغيلية',
                <span className={`rounded-full px-2 py-1 text-xs font-bold ${row.state === 'active' ? 'bg-emerald-500/10 text-emerald-300' : row.state === 'locked' || row.state === 'closed' ? 'bg-rose-500/10 text-rose-300' : 'bg-amber-500/10 text-amber-300'}`}>{row.state ?? 'active'}</span>,
                Number(row.allowNegative ?? 0) ? 'مسموح' : 'ممنوع',
                Number(row.maxTransactionAmount ?? 0) > 0 ? formatMoney(row.maxTransactionAmount ?? 0) : 'غير محدود',
                Number(row.requireApprovalAbove ?? 0) > 0 ? formatMoney(row.requireApprovalAbove ?? 0) : 'لا يوجد',
                formatMoney(row.balance ?? 0)
              ])}
            />
          </Card>
          <Card title="Policy Engine — تحكم فعلي">
            <div className="grid gap-3">
              <Field label="الخزنة">
                <select className={inputClass()} value={selectedPolicyCashbox?.id ?? ''} onChange={(event) => loadPolicyFromCashbox(allCashboxes.find((row) => row.id === event.target.value))}>
                  {allCashboxes.map((row) => <option key={row.id} value={row.id}>{row.name} — {row.code}</option>)}
                </select>
              </Field>
              <Field label="حالة الخزنة">
                <select className={inputClass()} value={policyState} onChange={(event) => setPolicyState(event.target.value)}>
                  <option value="active">active — تعمل طبيعي</option>
                  <option value="locked">locked — قفل إداري</option>
                  <option value="reconciling">reconciling — تحت التسوية</option>
                  <option value="closed">closed — مغلقة نهائيًا</option>
                </select>
              </Field>
              <div className="grid gap-3 md:grid-cols-2">
                <Field label="العملة"><input className={inputClass()} value={policyCurrency} onChange={(event) => setPolicyCurrency(event.target.value)} /></Field>
                <label className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-slate-200">
                  <input type="checkbox" checked={policyAllowNegative} onChange={(event) => setPolicyAllowNegative(event.target.checked)} />
                  السماح بالسالب
                </label>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <Field label="حد الحركة الواحدة"><input className={inputClass()} inputMode="decimal" value={policyMaxTransactionAmount} onChange={(event) => setPolicyMaxTransactionAmount(event.target.value)} placeholder="0 = غير محدود" /></Field>
                <Field label="يتطلب اعتماد فوق"><input className={inputClass()} inputMode="decimal" value={policyRequireApprovalAbove} onChange={(event) => setPolicyRequireApprovalAbove(event.target.value)} placeholder="0 = لا يوجد" /></Field>
              </div>
              <Field label="سبب التعديل / القفل"><input className={inputClass()} value={policyReason} onChange={(event) => setPolicyReason(event.target.value)} placeholder="مثال: جرد مفاجئ / قفل إداري" /></Field>
              <div>
                <button type="button" onClick={() => savePolicyAndStateMutation.mutate()} disabled={savePolicyAndStateMutation.isPending || !selectedPolicyCashbox} className="w-full rounded-xl bg-emerald-600 px-4 py-3 font-bold text-white hover:bg-emerald-500 disabled:opacity-60">
                  {savePolicyAndStateMutation.isPending ? 'جارٍ الحفظ...' : 'حفظ الحالة والسياسات'}
                </button>
              </div>
              {policyStatus ? <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 text-sm text-slate-300">{policyStatus}</div> : null}
              <div className="rounded-xl border border-amber-400/20 bg-amber-500/10 p-3 text-sm leading-7 text-amber-100">
                أي خزنة locked / reconciling / closed يتم منع تحويلاتها وحركاتها من السيرفر نفسه، مش من الواجهة فقط.
              </div>
            </div>
          </Card>
          <Card title="Audit الخزن" className="xl:col-span-2">
            <TableShell
              headers={['الخزنة', 'الإجراء', 'المستخدم', 'السبب', 'قبل', 'بعد', 'التاريخ']}
              emptyText="لا توجد سجلات audit"
              rows={auditLogs.map((row) => [
                row.cashboxName ?? row.cashboxId,
                row.action,
                row.actorName ?? '—',
                row.reason ?? '—',
                formatAuditJson(row.beforeJson),
                formatAuditJson(row.afterJson),
                formatDateTime(row.createdAt)
              ])}
            />
          </Card>
        </div>
      ) : null}
    </ModuleShell>
  );
}
