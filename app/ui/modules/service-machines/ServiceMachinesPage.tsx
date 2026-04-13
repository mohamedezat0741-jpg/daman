import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import type {
  ServiceMachineRow,
  ServiceMachineSettlementRow,
  ServiceMachineTransactionRow,
  ServiceMachinesOverview,
  ServiceMachinesReportFilters,
  ServiceMachinesReportPayload
} from '../../../shared/types/ipc';
import { AlertPanel, ModuleShell, StatGrid, TableShell, formatMoney } from '../common/ModuleShell';

function ensureOk<T>(result: { ok: boolean; data?: T; error?: string }) {
  if (!result.ok) throw new Error(result.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

const emptyReport: ServiceMachinesReportPayload = {
  filters: { status: 'all' },
  summary: {
    operationCount: 0,
    effectiveOperationCount: 0,
    reversedSourceCount: 0,
    reversalEntryCount: 0,
    totalCommission: 0,
    totalCashCollected: 0,
    totalRechargeAmount: 0,
    totalSaleAmount: 0,
    totalSettlementAmount: 0,
    totalAgentFunding: 0,
    totalAgentSettlementFromCashbox: 0,
    totalBalanceReturnedToAgent: 0,
    totalBalanceReturnedToCashbox: 0,
    netCashImpact: 0,
    netMachineImpact: 0,
    outstandingPayable: 0,
    agentLedgerBalance: 0
  },
  breakdown: {
    recharge: { key: 'recharge', label: 'شحن الرصيد', operationCount: 0, reversalEntryCount: 0, reversedSourceCount: 0, amount: 0, cashCollected: 0, commissionAmount: 0, cashboxIn: 0, cashboxOut: 0, netCashImpact: 0, machineDelta: 0, agentLedgerDelta: 0, outstandingDelta: 0 },
    sale: { key: 'sale', label: 'بيع الخدمات', operationCount: 0, reversalEntryCount: 0, reversedSourceCount: 0, amount: 0, cashCollected: 0, commissionAmount: 0, cashboxIn: 0, cashboxOut: 0, netCashImpact: 0, machineDelta: 0, agentLedgerDelta: 0, outstandingDelta: 0 },
    settlement: { key: 'settlement', label: 'تسويات المندوب/الرصيد', operationCount: 0, reversalEntryCount: 0, reversedSourceCount: 0, amount: 0, cashCollected: 0, commissionAmount: 0, cashboxIn: 0, cashboxOut: 0, netCashImpact: 0, machineDelta: 0, agentLedgerDelta: 0, outstandingDelta: 0 }
  },
  machineBuckets: [],
  cashboxBuckets: [],
  operations: [],
  effectiveOperations: []
};

export function ServiceMachinesPage() {
  const qc = useQueryClient();
  const { session, hasPermission } = useAuth();
  const actorUserId = session?.user.id ?? '';
  const canViewServiceMachines = hasPermission('Service Machines', 'view');
  const canCreateServiceMachine = hasPermission('Service Machines', 'create');
  const canEditServiceMachine = hasPermission('Service Machines', 'edit');
  const canArchiveServiceMachine = hasPermission('Service Machines', 'archive');
  const canDeleteServiceMachine = hasPermission('Service Machines', 'delete');
  const canRechargeServiceMachine = hasPermission('Service Machines', 'recharge');
  const canSellServiceMachine = hasPermission('Service Machines', 'sell');
  const canSettleServiceMachine = hasPermission('Service Machines', 'settle');
  const canReverseServiceMachine = hasPermission('Service Machines', 'reverse');
  const canExportServiceMachines = hasPermission('Service Machines', 'export');
  const [status, setStatus] = useState('');
  const [exportMessage, setExportMessage] = useState('');

  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newProvider, setNewProvider] = useState('');
  const [newMachineNumber, setNewMachineNumber] = useState('');
  const [newAgentName, setNewAgentName] = useState('');
  const [newAllowNegativeBalance, setNewAllowNegativeBalance] = useState(false);
  const [editingMachineId, setEditingMachineId] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editName, setEditName] = useState('');
  const [editProvider, setEditProvider] = useState('');
  const [editMachineNumber, setEditMachineNumber] = useState('');
  const [editAgentName, setEditAgentName] = useState('');
  const [editAllowNegativeBalance, setEditAllowNegativeBalance] = useState(false);

  const [rechargeMachineId, setRechargeMachineId] = useState('');
  const [rechargeAmount, setRechargeAmount] = useState('');
  const [rechargeCashboxId, setRechargeCashboxId] = useState('');
  const [rechargeReferenceCode, setRechargeReferenceCode] = useState('');
  const [rechargeFundingSource, setRechargeFundingSource] = useState<'cashbox' | 'agent'>('cashbox');

  const [saleMachineId, setSaleMachineId] = useState('');
  const [serviceName, setServiceName] = useState('');
  const [amount, setAmount] = useState('');
  const [cashCollected, setCashCollected] = useState('');
  const [commissionAmount, setCommissionAmount] = useState('0');
  const [saleCashboxId, setSaleCashboxId] = useState('');
  const [saleReferenceCode, setSaleReferenceCode] = useState('');

  const [settlementMachineId, setSettlementMachineId] = useState('');
  const [settlementAmount, setSettlementAmount] = useState('');
  const [settlementCashboxId, setSettlementCashboxId] = useState('');
  const [settlementAgentName, setSettlementAgentName] = useState('');
  const [settlementReferenceCode, setSettlementReferenceCode] = useState('');
  const [settlementKind, setSettlementKind] = useState<'cashbox_payment' | 'return_to_agent' | 'return_to_cashbox'>('cashbox_payment');

  const [reportFilters, setReportFilters] = useState<ServiceMachinesReportFilters>({ status: 'all' });

  const overview = useQuery<ServiceMachinesOverview>({
    queryKey: ['service-machines-overview'],
    queryFn: async () => ensureOk<ServiceMachinesOverview>(await window.daman.getServiceMachinesOverview()),
    enabled: canViewServiceMachines
  });

  const report = useQuery<ServiceMachinesReportPayload>({
    queryKey: ['service-machines-report', reportFilters],
    queryFn: async () => ensureOk<ServiceMachinesReportPayload>(await window.daman.getServiceMachinesReport(reportFilters)),
    enabled: canViewServiceMachines
  });

  const machines = overview.data?.machines ?? [];
  const transactions = overview.data?.transactions ?? [];
  const settlements = overview.data?.settlements ?? [];
  const cashboxes = overview.data?.cashboxes ?? [];
  const summary = overview.data?.summary ?? { count: 0, settlementCount: 0, totalCash: 0, totalCommission: 0, totalRecharged: 0, totalConsumed: 0, totalSettled: 0, outstandingPayable: 0, agentLedgerBalance: 0, totalAgentFunding: 0, totalBalanceReturnedToAgent: 0, totalBalanceReturnedToCashbox: 0 };
  const reportData = report.data ?? emptyReport;

  const selectedRechargeMachine = useMemo(() => machines.find((row) => row.id === rechargeMachineId) ?? null, [machines, rechargeMachineId]);
  const selectedRechargeCashbox = useMemo(() => cashboxes.find((row) => row.id === (rechargeCashboxId || 'cashbox-main')) ?? null, [cashboxes, rechargeCashboxId]);
  const selectedSaleMachine = useMemo(() => machines.find((row) => row.id === saleMachineId) ?? null, [machines, saleMachineId]);
  const selectedSaleCashbox = useMemo(() => cashboxes.find((row) => row.id === (saleCashboxId || 'cashbox-main')) ?? null, [cashboxes, saleCashboxId]);
  const selectedSettlementMachine = useMemo(() => machines.find((row) => row.id === settlementMachineId) ?? null, [machines, settlementMachineId]);
  const selectedSettlementCashbox = useMemo(() => cashboxes.find((row) => row.id === (settlementCashboxId || 'cashbox-main')) ?? null, [cashboxes, settlementCashboxId]);
  const activeMachines = useMemo(() => machines.filter((row) => Number(row.isActive ?? 1) === 1), [machines]);
  const editingMachine = useMemo(() => machines.find((row) => row.id === editingMachineId) ?? null, [machines, editingMachineId]);

  const rechargeAmountValue = Number(rechargeAmount || 0);
  const saleAmountValue = Number(amount || 0);
  const saleCashCollectedValue = Number(cashCollected || amount || 0);
  const saleCommissionValue = Number(commissionAmount || 0);
  const settlementAmountValue = Number(settlementAmount || 0);

  const rechargeValidation = useMemo(() => {
    if (!rechargeMachineId) return 'اختر الماكينة أولًا';
    if (rechargeAmountValue <= 0) return 'قيمة الشحن يجب أن تكون أكبر من صفر';
    if (rechargeFundingSource === 'cashbox' && selectedRechargeCashbox && Number(selectedRechargeCashbox.balance ?? 0) + 0.001 < rechargeAmountValue) return 'رصيد الخزنة لا يكفي للشحن';
    return '';
  }, [rechargeMachineId, rechargeAmountValue, selectedRechargeCashbox, rechargeFundingSource]);

  const saleValidation = useMemo(() => {
    if (!saleMachineId) return 'اختر الماكينة أولًا';
    if (!serviceName.trim()) return 'اسم الخدمة مطلوب';
    if (saleAmountValue <= 0) return 'قيمة الخدمة يجب أن تكون أكبر من صفر';
    if (saleCashCollectedValue <= 0) return 'الكاش المحصل يجب أن يكون أكبر من صفر';
    if (saleCommissionValue < 0) return 'العمولة لا يمكن أن تكون سالبة';
    if (saleCommissionValue - saleCashCollectedValue > 0.001) return 'العمولة لا يمكن أن تتجاوز الكاش المحصل';
    if (selectedSaleMachine && Number(selectedSaleMachine.allowNegativeBalance ?? 0) !== 1 && Number(selectedSaleMachine.balance ?? 0) + 0.001 < saleAmountValue) return 'رصيد الماكينة لا يكفي';
    return '';
  }, [saleMachineId, serviceName, saleAmountValue, saleCashCollectedValue, saleCommissionValue, selectedSaleMachine]);

  const settlementValidation = useMemo(() => {
    if (!settlementMachineId) return 'اختر الماكينة أولًا';
    if (settlementAmountValue <= 0) return 'قيمة التسوية يجب أن تكون أكبر من صفر';
    const machineBalance = Number(selectedSettlementMachine?.balance ?? 0);
    const agentBalance = Number(selectedSettlementMachine?.agentLedgerBalance ?? selectedSettlementMachine?.outstandingPayable ?? 0);
    if (settlementKind === 'cashbox_payment') {
      if (settlementAmountValue - agentBalance > 0.001) return 'المبلغ أكبر من رصيد المندوب الحالي';
      if (selectedSettlementCashbox && Number(selectedSettlementCashbox.balance ?? 0) + 0.001 < settlementAmountValue) return 'رصيد الخزنة لا يكفي للسداد';
    }
    if (settlementKind === 'return_to_agent') {
      if (settlementAmountValue - machineBalance > 0.001) return 'المبلغ أكبر من الرصيد المتبقي على الماكينة';
      if (settlementAmountValue - agentBalance > 0.001) return 'المبلغ أكبر من رصيد المندوب الحالي';
    }
    if (settlementKind === 'return_to_cashbox') {
      if (settlementAmountValue - machineBalance > 0.001) return 'المبلغ أكبر من الرصيد المتبقي على الماكينة';
    }
    return '';
  }, [settlementMachineId, settlementAmountValue, selectedSettlementMachine, selectedSettlementCashbox, settlementKind]);

  const refreshOverview = async () => {
    await qc.invalidateQueries({ queryKey: ['service-machines-overview'] });
    await qc.invalidateQueries({ queryKey: ['service-machines-report'] });
  };

  const startEditMachine = (machine: ServiceMachineRow) => {
    setEditingMachineId(machine.id);
    setEditCode(machine.code || '');
    setEditName(machine.name || '');
    setEditProvider(machine.provider || '');
    setEditMachineNumber(machine.machineNumber || '');
    setEditAgentName(machine.agentName || '');
    setEditAllowNegativeBalance(Number(machine.allowNegativeBalance ?? 0) === 1);
  };

  const createMachine = useMutation({
    mutationFn: async () => ensureOk(await window.daman.createServiceMachine({ code: newCode, name: newName, provider: newProvider, machineNumber: newMachineNumber, agentName: newAgentName, allowNegativeBalance: newAllowNegativeBalance, actorUserId })),
    onSuccess: async () => {
      setStatus('تم إنشاء ماكينة الخدمات');
      setNewCode('');
      setNewName('');
      setNewProvider('');
      setNewMachineNumber('');
      setNewAgentName('');
      setNewAllowNegativeBalance(false);
      await refreshOverview();
    },
    onError: (e) => setStatus((e as Error).message)
  });

  const updateMachine = useMutation({
    mutationFn: async () => ensureOk(await window.daman.updateServiceMachine({ machineId: editingMachineId, code: editCode, name: editName, provider: editProvider, machineNumber: editMachineNumber, agentName: editAgentName, allowNegativeBalance: editAllowNegativeBalance, actorUserId })),
    onSuccess: async () => {
      setStatus('تم تحديث بيانات الماكينة');
      setEditingMachineId('');
      await refreshOverview();
    },
    onError: (e) => setStatus((e as Error).message)
  });

  const setMachineActive = useMutation({
    mutationFn: async (input: { machineId: string; isActive: boolean }) => ensureOk(await window.daman.setServiceMachineActive({ ...input, actorUserId })),
    onSuccess: async (_result, vars) => {
      setStatus(vars.isActive ? 'تمت إعادة تفعيل الماكينة' : 'تمت أرشفة الماكينة');
      await refreshOverview();
    },
    onError: (e) => setStatus((e as Error).message)
  });

  const deleteMachine = useMutation({
    mutationFn: async (machineId: string) => ensureOk(await window.daman.deleteServiceMachine({ machineId, actorUserId })),
    onSuccess: async () => {
      setStatus('تم حذف الماكينة');
      setEditingMachineId('');
      await refreshOverview();
    },
    onError: (e) => setStatus((e as Error).message)
  });

  const recharge = useMutation({
    mutationFn: async () => ensureOk(await window.daman.rechargeServiceMachine({ machineId: rechargeMachineId, amount: rechargeAmountValue, cashboxId: rechargeFundingSource === 'cashbox' ? (rechargeCashboxId || undefined) : undefined, fundingSource: rechargeFundingSource, referenceCode: rechargeReferenceCode || undefined, actorUserId })),
    onSuccess: async () => {
      setStatus('تم شحن رصيد الماكينة');
      setRechargeAmount('');
      setRechargeReferenceCode('');
      setRechargeFundingSource('cashbox');
      await refreshOverview();
    },
    onError: (e) => setStatus((e as Error).message)
  });

  const sell = useMutation({
    mutationFn: async () => ensureOk(await window.daman.sellServiceMachineBalance({ machineId: saleMachineId, serviceName, amount: saleAmountValue, cashCollected: saleCashCollectedValue, commissionAmount: saleCommissionValue, cashboxId: saleCashboxId || undefined, referenceCode: saleReferenceCode || undefined, actorUserId })),
    onSuccess: async () => {
      setStatus('تم تسجيل بيع الخدمة');
      setServiceName('');
      setAmount('');
      setCashCollected('');
      setCommissionAmount('0');
      setSaleReferenceCode('');
      await refreshOverview();
    },
    onError: (e) => setStatus((e as Error).message)
  });

  const settle = useMutation({
    mutationFn: async () => ensureOk(await window.daman.settleServiceMachineAgent({ machineId: settlementMachineId, amount: settlementAmountValue, cashboxId: settlementKind === 'return_to_agent' ? undefined : (settlementCashboxId || undefined), paymentMethod: 'cash', settlementKind, agentName: settlementAgentName || undefined, referenceCode: settlementReferenceCode || undefined, actorUserId })),
    onSuccess: async () => {
      setStatus('تم تسجيل سداد المندوب');
      setSettlementAmount('');
      setSettlementReferenceCode('');
      setSettlementKind('cashbox_payment');
      await refreshOverview();
    },
    onError: (e) => setStatus((e as Error).message)
  });

  const reverse = useMutation({
    mutationFn: async (transactionId: string) => ensureOk(await window.daman.reverseServiceMachineTransaction({ transactionId, actorUserId })),
    onSuccess: async () => {
      setStatus('تم عكس حركة الماكينة');
      await refreshOverview();
    },
    onError: (e) => setStatus((e as Error).message)
  });

  const reverseSettlement = useMutation({
    mutationFn: async (settlementId: string) => ensureOk(await window.daman.reverseServiceMachineSettlement({ settlementId, actorUserId })),
    onSuccess: async () => {
      setStatus('تم عكس سداد المندوب');
      await refreshOverview();
    },
    onError: (e) => setStatus((e as Error).message)
  });

  if (!canViewServiceMachines) {
    return <ModuleShell title="خدمات ماكينات الدفع" subtitle="Phase 4 reports: تقارير مستقلة تفصل بين النشاط الخام والحقيقة المالية الفعلية، بدون أي خلط مع المبيعات أو سداد الفواتير أو وسائل الدفع.">
      <AlertPanel tone="warning">ليس لديك صلاحية الاطلاع على هذا القسم. الصلاحية المطلوبة: Service Machines.view</AlertPanel>
    </ModuleShell>;
  }

  return <ModuleShell title="خدمات ماكينات الدفع" subtitle="Phase 4 reports: تقارير مستقلة تفصل بين النشاط الخام والحقيقة المالية الفعلية، بدون أي خلط مع المبيعات أو سداد الفواتير أو وسائل الدفع.">
    <StatGrid items={[
      { label: 'عدد الماكينات', value: machines.length },
      { label: 'صافي الكاش المحصل', value: formatMoney(Number(summary.totalCash || 0)) },
      { label: 'صافي العمولة', value: formatMoney(Number(summary.totalCommission || 0)) },
      { label: 'المتبقي المستحق', value: formatMoney(Number(summary.outstandingPayable || 0)) }
    ]} />
    <StatGrid items={[
      { label: 'صافي الرصيد المشحون', value: formatMoney(Number(summary.totalRecharged || 0)) },
      { label: 'صافي الرصيد المستهلك', value: formatMoney(Number(summary.totalConsumed || 0)) },
      { label: 'صافي السداد للمندوب', value: formatMoney(Number(summary.totalSettled || 0)) },
      { label: 'عدد حركات السداد الفعلية', value: summary.settlementCount }
    ]} />
    {status ? <div className="mb-4"><AlertPanel tone={status.includes('تم') ? 'success' : 'warning'}>{status}</AlertPanel></div> : null}

    <div className="mb-5 grid gap-5 xl:grid-cols-2">
      <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <h3 className="text-lg font-bold">تعريف ماكينة خدمات</h3>
        <div className="grid gap-3 md:grid-cols-2">
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={newCode} onChange={(e) => setNewCode(e.target.value)} placeholder="كود الماكينة" />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="اسم الماكينة" />
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={newProvider} onChange={(e) => setNewProvider(e.target.value)} placeholder="اسم المزود" />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={newMachineNumber} onChange={(e) => setNewMachineNumber(e.target.value)} placeholder="رقم الماكينة" />
        </div>
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={newAgentName} onChange={(e) => setNewAgentName(e.target.value)} placeholder="اسم المندوب/المسؤول" />
        <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={newAllowNegativeBalance} onChange={(e) => setNewAllowNegativeBalance(e.target.checked)} /> السماح برصيد سالب لهذه الماكينة</label>
        <AlertPanel tone="neutral">الماكينة يمكن تمويلها من الخزنة أو من المندوب. وتفعيل الرصيد السالب يعني أن العجز الجديد يُسجل تلقائيًا على ذمة المندوب.</AlertPanel>
        {!canCreateServiceMachine ? <AlertPanel tone="warning">ليس لديك صلاحية تعريف ماكينات الخدمات.</AlertPanel> : null}
        <button className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white disabled:opacity-50" disabled={createMachine.isPending || !canCreateServiceMachine || !newCode || !newName || !newProvider} onClick={() => createMachine.mutate()}>حفظ الماكينة</button>
      </div>

      <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <h3 className="text-lg font-bold">شحن رصيد للماكينة</h3>
        <div className="grid gap-3 md:grid-cols-3">
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={rechargeMachineId} onChange={(e) => setRechargeMachineId(e.target.value)}><option value="">اختر الماكينة</option>{activeMachines.map((machine) => <option key={machine.id} value={machine.id}>{machine.name}</option>)}</select>
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={rechargeFundingSource} onChange={(e) => setRechargeFundingSource(e.target.value as 'cashbox' | 'agent')}><option value="cashbox">تمويل من الخزنة</option><option value="agent">تمويل من المندوب</option></select>
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={rechargeCashboxId} onChange={(e) => setRechargeCashboxId(e.target.value)} disabled={rechargeFundingSource === 'agent'}><option value="">الخزنة الافتراضية</option>{cashboxes.map((cashbox) => <option key={cashbox.id} value={cashbox.id}>{cashbox.name}</option>)}</select>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" value={rechargeAmount} onChange={(e) => setRechargeAmount(e.target.value)} placeholder="قيمة الشحن" />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={rechargeReferenceCode} onChange={(e) => setRechargeReferenceCode(e.target.value)} placeholder="رقم المرجع" />
        </div>
        <AlertPanel tone={rechargeValidation ? 'warning' : 'neutral'}>
          {rechargeValidation || (rechargeFundingSource === 'agent' ? `رصيد الماكينة بعد الشحن: ${formatMoney(Number(selectedRechargeMachine?.balance ?? 0) + rechargeAmountValue)} | رصيد المندوب بعد الشحن: ${formatMoney(Number(selectedRechargeMachine?.agentLedgerBalance ?? 0) + rechargeAmountValue)}` : `رصيد الماكينة بعد الشحن: ${formatMoney(Number(selectedRechargeMachine?.balance ?? 0) + rechargeAmountValue)} | رصيد الخزنة بعد الشحن: ${formatMoney(Number(selectedRechargeCashbox?.balance ?? 0) - rechargeAmountValue)}`)}
        </AlertPanel>
        {!canRechargeServiceMachine ? <AlertPanel tone="warning">ليس لديك صلاحية شحن رصيد الماكينات.</AlertPanel> : null}
        <button className="rounded-xl bg-sky-600 px-4 py-2 font-bold text-white disabled:opacity-50" disabled={recharge.isPending || !canRechargeServiceMachine || !!rechargeValidation} onClick={() => recharge.mutate()}>تسجيل الشحن</button>
      </div>
    </div>

    <div className="mb-5 grid gap-5 xl:grid-cols-2">
      <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <h3 className="text-lg font-bold">بيع خدمة من رصيد الماكينة</h3>
        <div className="grid gap-3 md:grid-cols-2">
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={saleMachineId} onChange={(e) => setSaleMachineId(e.target.value)}><option value="">اختر الماكينة</option>{activeMachines.map((machine) => <option key={machine.id} value={machine.id}>{machine.name}</option>)}</select>
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={saleCashboxId} onChange={(e) => setSaleCashboxId(e.target.value)}><option value="">الخزنة الافتراضية</option>{cashboxes.map((cashbox) => <option key={cashbox.id} value={cashbox.id}>{cashbox.name}</option>)}</select>
        </div>
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={serviceName} onChange={(e) => setServiceName(e.target.value)} placeholder="نوع الخدمة" />
        <div className="grid gap-3 md:grid-cols-2">
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="قيمة الخدمة من الرصيد" />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" value={cashCollected} onChange={(e) => setCashCollected(e.target.value)} placeholder="الكاش المحصل" />
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" value={commissionAmount} onChange={(e) => setCommissionAmount(e.target.value)} placeholder="العمولة/الربح" />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={saleReferenceCode} onChange={(e) => setSaleReferenceCode(e.target.value)} placeholder="رقم العملية" />
        </div>
        <AlertPanel tone={saleValidation ? 'warning' : 'neutral'}>
          {saleValidation || `رصيد الماكينة بعد العملية: ${formatMoney(Number(selectedSaleMachine?.balance ?? 0) - saleAmountValue)} | رصيد الخزنة بعد التحصيل: ${formatMoney(Number(selectedSaleCashbox?.balance ?? 0) + saleCashCollectedValue)} | ذمة المندوب بعد العملية: ${formatMoney(Number(selectedSaleMachine?.agentLedgerBalance ?? 0) + Math.max(0, -(Number(selectedSaleMachine?.balance ?? 0) - saleAmountValue)) - Math.max(0, -Number(selectedSaleMachine?.balance ?? 0)))} | الربح المتوقع: ${formatMoney(saleCashCollectedValue - saleAmountValue)}`}
        </AlertPanel>
        <AlertPanel tone="neutral">لا يوجد ربط بعميل أو نقاط ولاء هنا. هذا القسم مالي تشغيلي فقط.</AlertPanel>
        {!canSellServiceMachine ? <AlertPanel tone="warning">ليس لديك صلاحية بيع خدمات الماكينات.</AlertPanel> : null}
        <button className="rounded-xl bg-violet-600 px-4 py-2 font-bold text-white disabled:opacity-50" disabled={sell.isPending || !canSellServiceMachine || !!saleValidation} onClick={() => sell.mutate()}>تسجيل الخدمة</button>
      </div>

      <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <h3 className="text-lg font-bold">سداد المندوب</h3>
        <div className="grid gap-3 md:grid-cols-3">
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={settlementMachineId} onChange={(e) => { setSettlementMachineId(e.target.value); const machine = machines.find((row) => row.id === e.target.value); setSettlementAgentName(String(machine?.agentName ?? '')); }}><option value="">اختر الماكينة</option>{activeMachines.map((machine) => <option key={machine.id} value={machine.id}>{machine.name}</option>)}</select>
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={settlementKind} onChange={(e) => setSettlementKind(e.target.value as 'cashbox_payment' | 'return_to_agent' | 'return_to_cashbox')}><option value="cashbox_payment">سداد للمندوب من الخزنة</option><option value="return_to_agent">استرداد رصيد من الماكينة للمندوب</option><option value="return_to_cashbox">استرداد رصيد من الماكينة للخزنة</option></select>
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={settlementCashboxId} onChange={(e) => setSettlementCashboxId(e.target.value)} disabled={settlementKind === 'return_to_agent'}><option value="">الخزنة الافتراضية</option>{cashboxes.map((cashbox) => <option key={cashbox.id} value={cashbox.id}>{cashbox.name}</option>)}</select>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" value={settlementAmount} onChange={(e) => setSettlementAmount(e.target.value)} placeholder="قيمة التسوية" />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={settlementKind === 'cashbox_payment' ? 'نقدي من الخزنة' : settlementKind === 'return_to_agent' ? 'من رصيد الماكينة للمندوب' : 'من رصيد الماكينة للخزنة'} disabled />
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={settlementAgentName} onChange={(e) => setSettlementAgentName(e.target.value)} placeholder="اسم المندوب" />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={settlementReferenceCode} onChange={(e) => setSettlementReferenceCode(e.target.value)} placeholder="رقم المرجع/الإيصال" />
        </div>
        <AlertPanel tone={settlementValidation ? 'warning' : 'neutral'}>
          {settlementValidation || (settlementKind === 'cashbox_payment' ? `رصيد المندوب بعد السداد: ${formatMoney(Number(selectedSettlementMachine?.agentLedgerBalance ?? 0) - settlementAmountValue)} | رصيد الخزنة بعد السداد: ${formatMoney(Number(selectedSettlementCashbox?.balance ?? 0) - settlementAmountValue)}` : settlementKind === 'return_to_agent' ? `رصيد المندوب بعد الاسترداد: ${formatMoney(Number(selectedSettlementMachine?.agentLedgerBalance ?? 0) - settlementAmountValue)} | رصيد الماكينة بعد الاسترداد: ${formatMoney(Number(selectedSettlementMachine?.balance ?? 0) - settlementAmountValue)}` : `رصيد الماكينة بعد التحويل: ${formatMoney(Number(selectedSettlementMachine?.balance ?? 0) - settlementAmountValue)} | رصيد الخزنة بعد التحويل: ${formatMoney(Number(selectedSettlementCashbox?.balance ?? 0) + settlementAmountValue)}`)}
        </AlertPanel>
        <AlertPanel tone="neutral">هذه الشاشة تجمع 3 أشياء مختلفة: سداد للمندوب من الخزنة، استرداد رصيد متبقٍ للمندوب، أو إعادة الرصيد المتبقي للخزنة. خلطهم تحت اسم واحد كان سبب اللخبطة أساسًا.</AlertPanel>
        {!canSettleServiceMachine ? <AlertPanel tone="warning">ليس لديك صلاحية سداد مندوبي ماكينات الخدمات.</AlertPanel> : null}
        <button className="rounded-xl bg-amber-600 px-4 py-2 font-bold text-white disabled:opacity-50" disabled={settle.isPending || !canSettleServiceMachine || !!settlementValidation} onClick={() => settle.mutate()}>تسجيل السداد</button>
      </div>
    </div>

    <TableShell headers={['الماكينة', 'الرقم', 'المزود', 'المندوب', 'الرصيد الحالي', 'يسمح بالسالب', 'المشحون', 'المستهلك', 'إجمالي التسويات', 'ذمة المندوب', 'الحالة', 'إدارة']} emptyText="لا توجد ماكينات" rows={machines.map((machine: ServiceMachineRow) => [
      machine.name,
      machine.machineNumber || '—',
      machine.provider,
      machine.agentName || '—',
      formatMoney(Number(machine.balance || 0)),
      Number(machine.allowNegativeBalance ?? 0) === 1 ? 'نعم' : 'لا',
      formatMoney(Number(machine.totalRecharged || 0)),
      formatMoney(Number(machine.totalConsumed || 0)),
      formatMoney(Number(machine.totalSettled || 0)),
      formatMoney(Number(machine.agentLedgerBalance || machine.outstandingPayable || 0)),
      Number(machine.isActive ?? 1) === 1 ? 'نشطة' : 'موقفة',
      <div className="flex flex-wrap gap-2">
        {canEditServiceMachine ? <button onClick={() => startEditMachine(machine)} className="rounded-xl border border-slate-700 px-3 py-1 text-xs text-slate-200">تعديل</button> : <span className="text-xs text-slate-500">—</span>}
        {canArchiveServiceMachine ? <button onClick={() => {
          if (window.confirm(Number(machine.isActive ?? 1) === 1 ? 'أرشفة الماكينة؟ سيُرفض الطلب إذا كان عليها رصيد أو ذمة مفتوحة.' : 'إعادة تفعيل الماكينة؟')) {
            setMachineActive.mutate({ machineId: machine.id, isActive: Number(machine.isActive ?? 1) !== 1 });
          }
        }} className="rounded-xl border border-amber-700 px-3 py-1 text-xs text-amber-200">{Number(machine.isActive ?? 1) === 1 ? 'أرشفة' : 'تفعيل'}</button> : null}
        {canDeleteServiceMachine ? <button onClick={() => {
          if (window.confirm('حذف الماكينة نهائيًا؟ سيُرفض الحذف إذا كان عليها أي تاريخ مالي.')) deleteMachine.mutate(machine.id);
        }} className="rounded-xl border border-rose-700 px-3 py-1 text-xs text-rose-200">حذف</button> : null}
      </div>
    ])} />
    {editingMachine ? <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold">تعديل بيانات الماكينة</h3>
          <p className="text-sm text-slate-400">التعديل هنا آمن ويغيّر الحقول التعريفية فقط. الحذف ممنوع عند وجود تاريخ، والأرشفة ترفض إذا كان هناك رصيد أو ذمة مفتوحة.</p>
        </div>
        <button className="rounded-xl border border-slate-700 px-3 py-2 text-sm" onClick={() => setEditingMachineId('')}>إغلاق</button>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={editCode} onChange={(e) => setEditCode(e.target.value)} placeholder="كود الماكينة" />
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={editName} onChange={(e) => setEditName(e.target.value)} placeholder="اسم الماكينة" />
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={editProvider} onChange={(e) => setEditProvider(e.target.value)} placeholder="اسم المزود" />
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={editMachineNumber} onChange={(e) => setEditMachineNumber(e.target.value)} placeholder="رقم الماكينة" />
      </div>
      <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={editAgentName} onChange={(e) => setEditAgentName(e.target.value)} placeholder="اسم المندوب/المسؤول" />
      <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={editAllowNegativeBalance} onChange={(e) => setEditAllowNegativeBalance(e.target.checked)} /> السماح برصيد سالب</label>
      <AlertPanel tone="neutral">الرصيد الحالي: {formatMoney(Number(editingMachine.balance ?? 0))} — ذمة المندوب الحالية: {formatMoney(Number(editingMachine.agentLedgerBalance ?? editingMachine.outstandingPayable ?? 0))}</AlertPanel>
      {!canEditServiceMachine ? <AlertPanel tone="warning">ليس لديك صلاحية تعديل بيانات الماكينات.</AlertPanel> : null}
      <button className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white disabled:opacity-50" disabled={updateMachine.isPending || !canEditServiceMachine || !editCode || !editName || !editProvider} onClick={() => updateMachine.mutate()}>حفظ التعديلات</button>
    </div> : null}

    <div className="mt-5 rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold">تقارير ماكينات الخدمات</h3>
          <p className="text-sm text-slate-400">هذا القسم يحسب الحقيقة المالية الفعلية فقط. النشاط الخام يُعرض للمراجعة، لكن الأرقام الأساسية تُبنى على العمليات الفعالة بعد استبعاد الأصول المعكوسة واحتساب قيود العكس بشكل صحيح.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="rounded-xl border border-slate-700 px-3 py-2 text-sm disabled:opacity-50" onClick={() => report.refetch()} disabled={report.isFetching || !canViewServiceMachines}>تحديث التقرير</button>
          <button className="rounded-xl border border-emerald-700 px-3 py-2 text-sm text-emerald-200 disabled:opacity-50" disabled={!canExportServiceMachines} onClick={async () => {
            const result = await window.daman.exportServiceMachinesReportCsv(reportFilters);
            setExportMessage(result.ok ? 'تم تصدير CSV لتقرير الماكينات' : (result.error || 'فشل تصدير CSV'));
          }}>تصدير CSV</button>
          <button className="rounded-xl border border-sky-700 px-3 py-2 text-sm text-sky-200 disabled:opacity-50" disabled={!canExportServiceMachines} onClick={async () => {
            const result = await window.daman.exportServiceMachinesReportPdf(reportFilters);
            setExportMessage(result.ok ? 'تم تصدير PDF لتقرير الماكينات' : (result.error || 'فشل تصدير PDF'));
          }}>تصدير PDF</button>
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-5">
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="date" value={reportFilters.from ?? ''} onChange={(e) => setReportFilters((prev) => ({ ...prev, from: e.target.value || undefined }))} />
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="date" value={reportFilters.to ?? ''} onChange={(e) => setReportFilters((prev) => ({ ...prev, to: e.target.value || undefined }))} />
        <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={reportFilters.machineId ?? ''} onChange={(e) => setReportFilters((prev) => ({ ...prev, machineId: e.target.value || undefined }))}>
          <option value="">كل الماكينات</option>
          {machines.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
        <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={reportFilters.cashboxId ?? ''} onChange={(e) => setReportFilters((prev) => ({ ...prev, cashboxId: e.target.value || undefined }))}>
          <option value="">كل الخزن</option>
          {cashboxes.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
        <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={reportFilters.status ?? 'all'} onChange={(e) => setReportFilters((prev) => ({ ...prev, status: e.target.value as ServiceMachinesReportFilters['status'] }))}>
          <option value="all">كل الحالات</option>
          <option value="posted">الفعالة فقط</option>
          <option value="reversed">الأصول المعكوسة فقط</option>
        </select>
      </div>
      {exportMessage ? <AlertPanel tone={exportMessage.includes('تم') ? 'success' : 'warning'}>{exportMessage}</AlertPanel> : null}
      <StatGrid items={[
        { label: 'السجلات المطابقة', value: reportData.summary.operationCount },
        { label: 'العمليات الفعالة', value: reportData.summary.effectiveOperationCount },
        { label: 'الأصول المعكوسة', value: reportData.summary.reversedSourceCount },
        { label: 'قيود العكس', value: reportData.summary.reversalEntryCount }
      ]} />
      <StatGrid items={[
        { label: 'صافي الكاش المحصل', value: formatMoney(Number(reportData.summary.totalCashCollected || 0)) },
        { label: 'صافي العمولة', value: formatMoney(Number(reportData.summary.totalCommission || 0)) },
        { label: 'صافي أثر الخزنة', value: formatMoney(Number(reportData.summary.netCashImpact || 0)) },
        { label: 'صافي ذمة المندوب', value: formatMoney(Number(reportData.summary.agentLedgerBalance || reportData.summary.outstandingPayable || 0)) }
      ]} />
      <AlertPanel tone="neutral">لو ظهر عندك نشاط كثير لكن صافي الأثر صفر، فهذا ليس خطأ. هذا معناه أن هناك عمليات تم عكسها، والتقرير هنا لا يكذب ليجمل الصورة.</AlertPanel>
      <TableShell headers={['النوع', 'عدد العمليات', 'قيود العكس', 'الأصول المعكوسة', 'الصافي', 'الكاش', 'العمولة', 'أثر الخزنة', 'أثر ذمة المندوب']} emptyText="لا توجد بيانات تقرير" rows={Object.values(reportData.breakdown).map((row) => [
        row.label,
        row.operationCount,
        row.reversalEntryCount,
        row.reversedSourceCount,
        formatMoney(Number(row.amount || 0)),
        formatMoney(Number(row.cashCollected || 0)),
        formatMoney(Number(row.commissionAmount || 0)),
        formatMoney(Number(row.netCashImpact || 0)),
        formatMoney(Number(row.outstandingDelta || 0))
      ])} />
      <TableShell headers={['الماكينة', 'المزود', 'المندوب', 'عدد العمليات', 'صافي الشحن', 'صافي البيع', 'صافي التسويات', 'الكاش المحصل', 'العمولة', 'الرصيد الحالي', 'ذمة المندوب الحالية']} emptyText="لا توجد ماكينات ضمن الفلاتر" rows={reportData.machineBuckets.map((row) => [
        row.machineName,
        row.provider || '—',
        row.agentName || '—',
        row.operationCount,
        formatMoney(Number(row.rechargeAmount || 0)),
        formatMoney(Number(row.saleAmount || 0)),
        formatMoney(Number(row.settlementAmount || 0)),
        formatMoney(Number(row.cashCollected || 0)),
        formatMoney(Number(row.commissionAmount || 0)),
        formatMoney(Number(row.currentBalance || 0)),
        formatMoney(Number(row.currentOutstandingPayable || 0))
      ])} />
      <TableShell headers={['الخزنة', 'عدد العمليات', 'داخل', 'خارج', 'الصافي']} emptyText="لا توجد خزن ضمن الفلاتر" rows={reportData.cashboxBuckets.map((row) => [
        row.cashboxName,
        row.operationCount,
        formatMoney(Number(row.cashboxIn || 0)),
        formatMoney(Number(row.cashboxOut || 0)),
        formatMoney(Number(row.netCashImpact || 0))
      ])} />
      <TableShell headers={['الوقت', 'الماكينة', 'النوع', 'التفصيل', 'الخزنة', 'القيمة', 'الكاش', 'العمولة', 'ذمة المندوب', 'أثر الخزنة', 'الحالة']} emptyText="لا توجد سجلات ضمن التقرير" rows={reportData.operations.slice(0, 250).map((row) => [
        new Date(row.createdAt).toLocaleString('ar-EG'),
        row.machineName,
        row.sourceType === 'recharge' ? `شحن (${row.fundingSource === 'agent' ? 'مندوب' : 'خزنة'})` : row.sourceType === 'sale' ? 'بيع خدمة' : 'تسوية',
        row.serviceName || (row.settlementKind === 'cashbox_payment' ? 'سداد من الخزنة' : row.settlementKind === 'return_to_agent' ? 'استرداد للمندوب' : row.settlementKind === 'return_to_cashbox' ? 'تحويل للخزنة' : row.paymentMethod) || '—',
        row.cashboxName || '—',
        formatMoney(Number(row.amount || 0)),
        formatMoney(Number(row.cashCollected || 0)),
        formatMoney(Number(row.commissionAmount || 0)),
        formatMoney(Number(row.agentLedgerDelta || 0)),
        formatMoney(Number(row.netCashImpact || 0)),
        `${row.status}${row.isReversalEntry ? ' / reversal' : ''}`
      ])} />
    </div>

    <div className="mt-5">
      <TableShell headers={['الوقت', 'الماكينة', 'الخدمة/النوع', 'مصدر الشحن', 'الخزنة', 'القيمة', 'الكاش', 'العمولة', 'ذمة المندوب', 'المرجع', 'الحالة', 'إجراء']} emptyText="لا توجد حركات" rows={transactions.map((row: ServiceMachineTransactionRow) => [
        new Date(row.createdAt).toLocaleString('ar-EG'),
        row.machineName,
        row.txType === 'sale' ? (row.serviceName || 'خدمة') : row.txType === 'recharge' ? 'شحن رصيد' : 'عكس',
        row.fundingSource === 'agent' ? 'مندوب' : row.txType === 'recharge' ? 'خزنة' : '—',
        row.cashboxName || '—',
        formatMoney(Number(row.amount || 0)),
        formatMoney(Number(row.cashCollected || 0)),
        formatMoney(Number(row.commissionAmount || 0)),
        formatMoney(Number(row.agentLedgerDelta || 0)),
        row.referenceCode || '—',
        row.status,
        row.status === 'posted' && (row.txType === 'sale' || row.txType === 'recharge') && canReverseServiceMachine ? <button onClick={() => reverse.mutate(row.id)} className="rounded-xl border border-amber-700 px-3 py-1 text-xs text-amber-200">عكس</button> : row.status === 'posted' && (row.txType === 'sale' || row.txType === 'recharge') ? 'بدون صلاحية عكس' : '—'
      ])} />
    </div>

    <div className="mt-5">
      <TableShell headers={['الوقت', 'الماكينة', 'المزود', 'المندوب', 'نوع التسوية', 'الخزنة', 'المبلغ', 'أثر الماكينة', 'ذمة المندوب', 'المرجع', 'الحالة', 'إجراء']} emptyText="لا توجد تسويات" rows={settlements.map((row: ServiceMachineSettlementRow) => [
        new Date(row.createdAt).toLocaleString('ar-EG'),
        row.machineName,
        row.provider,
        row.agentName,
        row.settlementKind === 'cashbox_payment' ? 'سداد من الخزنة' : row.settlementKind === 'return_to_agent' ? 'استرداد للمندوب' : row.settlementKind === 'return_to_cashbox' ? 'تحويل للخزنة' : row.paymentMethod,
        row.cashboxName || '—',
        formatMoney(Number(row.amount || 0)),
        formatMoney(Number(row.machineDelta || 0)),
        formatMoney(Number(row.agentLedgerDelta || 0)),
        row.referenceCode || '—',
        row.status,
        row.status === 'posted' && canReverseServiceMachine ? <button onClick={() => reverseSettlement.mutate(row.id)} className="rounded-xl border border-amber-700 px-3 py-1 text-xs text-amber-200">عكس</button> : row.status === 'posted' ? 'بدون صلاحية عكس' : '—'
      ])} />
    </div>
  </ModuleShell>;
}
