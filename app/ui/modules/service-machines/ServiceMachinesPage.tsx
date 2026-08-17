import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import type {
  ServiceMachineRow,
  ServiceMachineReconciliationRow,
  ServiceMachineSettlementRow,
  ServiceMachineTransactionRow,
  FraudFlagRow,
  ServiceMachinesOverview,
  ServiceMachinesReportFilters,
  ServiceMachinesReportPayload
} from '../../../shared/types/ipc';
import { AlertPanel, ModuleShell, StatGrid, TableShell, formatMoney, formatDateTime } from '../common/ModuleShell'

function ensureOk<T>(result: { ok: boolean; data?: T; error?: string }) {
  if (!result.ok) throw new Error(result.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

type MachineTab = 'overview' | 'reconcile' | 'operations' | 'rules' | 'settings';
type SettlementKind = 'cashbox_payment' | 'return_to_agent' | 'return_to_cashbox';

type CommissionRuleMode = 'percentage' | 'fixed_per_tx' | 'hybrid';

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

const inputClass = 'rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500';
const cardClass = 'rounded-2xl border border-slate-800 bg-slate-950 p-4';
const sectionTitleClass = 'text-lg font-bold text-slate-100';


function fraudSeverityLabel(severity: string) {
  if (severity === 'critical') return 'حرج';
  if (severity === 'high') return 'مرتفع';
  if (severity === 'medium') return 'متوسط';
  return 'منخفض';
}

function fraudSeverityClass(severity: string) {
  if (severity === 'critical') return 'border-rose-500/60 bg-rose-500/15 text-rose-100';
  if (severity === 'high') return 'border-orange-500/60 bg-orange-500/15 text-orange-100';
  if (severity === 'medium') return 'border-amber-500/50 bg-amber-500/10 text-amber-100';
  return 'border-sky-500/40 bg-sky-500/10 text-sky-100';
}

function FraudFlagsPanel({ flags }: { flags: FraudFlagRow[] }) {
  const visible = flags.slice(0, 8);
  return <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
    <div className="mb-3 flex items-center justify-between">
      <h3 className={sectionTitleClass}>مؤشرات المخاطر</h3>
      <span className="rounded-full border border-slate-700 px-3 py-1 text-xs text-slate-300">{flags.length} مفتوحة</span>
    </div>
    {visible.length === 0 ? <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm text-emerald-100">لا توجد مؤشرات خطر مفتوحة.</div> : <div className="space-y-2">{visible.map((flag) => <div key={flag.id} className={`rounded-xl border p-3 text-sm ${fraudSeverityClass(flag.severity)}`}>
      <div className="flex items-center justify-between gap-3">
        <span className="font-bold">{flag.title}</span>
        <span className="text-xs opacity-80">{fraudSeverityLabel(flag.severity)} · Risk {flag.riskScore ?? '-'}</span>
      </div>
      <div className="mt-1 text-xs opacity-90">{flag.details || flag.ruleKey}</div>
      <div className="mt-1 text-xs opacity-80">الإجراء: {flag.enforcementAction === 'block' ? 'منع' : flag.enforcementAction === 'approval_required' ? 'اعتماد إلزامي' : flag.enforcementAction === 'review' ? 'مراجعة' : 'سماح'}</div>
      <div className="mt-1 text-xs opacity-70">{formatDateTime(flag.createdAt)}</div>
    </div>)}</div>}
  </div>;
}

function machineLabel(machine: ServiceMachineRow) {
  return `${machine.name}${machine.provider ? ` — ${machine.provider}` : ''}`;
}

function getMachineActualBalance(machine: ServiceMachineRow | null, manualActualBalance: string) {
  if (manualActualBalance.trim()) return Number(manualActualBalance || 0);
  return Number(machine?.balance ?? 0);
}

function calculateCommission(input: { mode: CommissionRuleMode; collectedAmount: number; transactionCount: number; percentage: number; fixedFee: number }) {
  const percentageCommission = input.collectedAmount * (input.percentage / 100);
  const fixedCommission = input.transactionCount * input.fixedFee;
  if (input.mode === 'percentage') return percentageCommission;
  if (input.mode === 'fixed_per_tx') return fixedCommission;
  return percentageCommission + fixedCommission;
}

export function ServiceMachinesPage() {
  const qc = useQueryClient();
  const { session, hasPermission } = useAuth();
  const actorUserId = session?.user.id ?? '';

  const canViewServiceMachines = hasPermission('service_machines', 'view');
  const canCreateServiceMachine = hasPermission('service_machines', 'create');
  const canEditServiceMachine = hasPermission('service_machines', 'edit');
  const canArchiveServiceMachine = hasPermission('service_machines', 'archive');
  const canDeleteServiceMachine = hasPermission('service_machines', 'delete');
  const canRechargeServiceMachine = hasPermission('service_machines', 'recharge');
  const canSellServiceMachine = hasPermission('service_machines', 'sell');
  const canSettleServiceMachine = hasPermission('service_machines', 'settle');
  const canReverseServiceMachine = hasPermission('service_machines', 'reverse');
  const canExportServiceMachines = hasPermission('service_machines', 'export');

  const [activeTab, setActiveTab] = useState<MachineTab>('overview');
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
  const [settlementKind, setSettlementKind] = useState<SettlementKind>('cashbox_payment');

  const [reconcileMachineId, setReconcileMachineId] = useState('');
  const [actualMachineBalance, setActualMachineBalance] = useState('');
  const [commissionMode, setCommissionMode] = useState<CommissionRuleMode>('percentage');
  const [commissionPercentage, setCommissionPercentage] = useState('1');
  const [fixedCommissionFee, setFixedCommissionFee] = useState('0');
  const [reconcileNote, setReconcileNote] = useState('');
  const [reconcileDecisionAction, setReconcileDecisionAction] = useState<'review_only' | 'apply_difference'>('review_only');
  const [reconcileDecisionReason, setReconcileDecisionReason] = useState('');
  const [reviewResolutionNote, setReviewResolutionNote] = useState('');
  const [reconcileApprovalRequired, setReconcileApprovalRequired] = useState(false);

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
  const reconciliations = overview.data?.reconciliations ?? [];
  const cashboxes = overview.data?.cashboxes ?? [];
  const fraudFlags = overview.data?.fraudFlags ?? [];
  const machineFraudFlags = reconcileMachineId ? fraudFlags.filter((flag) => flag.entityId === reconcileMachineId || reconciliations.some((row) => row.machineId === reconcileMachineId && row.id === flag.entityId)) : fraudFlags;
  const summary = overview.data?.summary ?? { count: 0, settlementCount: 0, totalCash: 0, totalCommission: 0, totalRecharged: 0, totalConsumed: 0, totalSettled: 0, outstandingPayable: 0, agentLedgerBalance: 0, totalAgentFunding: 0, totalBalanceReturnedToAgent: 0, totalBalanceReturnedToCashbox: 0 };
  const reportData = report.data ?? emptyReport;

  const activeMachines = useMemo(() => machines.filter((row) => Number(row.isActive ?? 1) === 1), [machines]);
  const selectedRechargeMachine = useMemo(() => machines.find((row) => row.id === rechargeMachineId) ?? null, [machines, rechargeMachineId]);
  const selectedRechargeCashbox = useMemo(() => cashboxes.find((row) => row.id === (rechargeCashboxId || 'cashbox-main')) ?? null, [cashboxes, rechargeCashboxId]);
  const selectedSaleMachine = useMemo(() => machines.find((row) => row.id === saleMachineId) ?? null, [machines, saleMachineId]);
  const selectedSaleCashbox = useMemo(() => cashboxes.find((row) => row.id === (saleCashboxId || 'cashbox-main')) ?? null, [cashboxes, saleCashboxId]);
  const selectedSettlementMachine = useMemo(() => machines.find((row) => row.id === settlementMachineId) ?? null, [machines, settlementMachineId]);
  const selectedSettlementCashbox = useMemo(() => cashboxes.find((row) => row.id === (settlementCashboxId || 'cashbox-main')) ?? null, [cashboxes, settlementCashboxId]);
  const selectedReconcileMachine = useMemo(() => machines.find((row) => row.id === reconcileMachineId) ?? null, [machines, reconcileMachineId]);
  const pendingReconciliation = useMemo(() => reconciliations.find((row) => row.machineId === reconcileMachineId && row.reviewStatus === 'pending') ?? null, [reconciliations, reconcileMachineId]);
  const editingMachine = useMemo(() => machines.find((row) => row.id === editingMachineId) ?? null, [machines, editingMachineId]);

  const rechargeAmountValue = Number(rechargeAmount || 0);
  const saleAmountValue = Number(amount || 0);
  const saleCashCollectedValue = Number(cashCollected || amount || 0);
  const saleCommissionValue = Number(commissionAmount || 0);
  const settlementAmountValue = Number(settlementAmount || 0);

  const reconciliation = useMemo(() => {
    const expectedBalance = Number(selectedReconcileMachine?.balance ?? 0);
    const actualBalance = getMachineActualBalance(selectedReconcileMachine, actualMachineBalance);
    const latestReconciliation = reconciliations.find((row) => row.machineId === reconcileMachineId && row.reviewStatus !== 'rejected') ?? null;
    const latestCutoff = latestReconciliation?.periodEndAt || latestReconciliation?.createdAt || null;
    const latestReconciliationTime = latestCutoff ? new Date(latestCutoff).getTime() : 0;
    const machineOperations = transactions.filter((row) => row.machineId === reconcileMachineId && row.status === 'posted');
    const saleOperations = machineOperations.filter((row) => row.txType === 'sale' && (!latestReconciliationTime || new Date(row.createdAt).getTime() > latestReconciliationTime));
    const collectedAmount = saleOperations.reduce((sum, row) => sum + Number(row.cashCollected || row.amount || 0), 0);
    const saleAmount = saleOperations.reduce((sum, row) => sum + Number(row.amount || 0), 0);
    const commission = calculateCommission({
      mode: commissionMode,
      collectedAmount,
      transactionCount: saleOperations.length,
      percentage: Number(commissionPercentage || 0),
      fixedFee: Number(fixedCommissionFee || 0)
    });
    const difference = Number((actualBalance - expectedBalance).toFixed(2));
    const netSettlement = actualBalance - commission;
    const statusLabel = Math.abs(difference) < 0.01 ? 'متطابق' : difference < 0 ? 'عجز' : 'زيادة';
    const tone = Math.abs(difference) < 0.01 ? 'success' : difference < 0 ? 'warning' : 'neutral';
    return { expectedBalance, actualBalance, collectedAmount, saleAmount, commission, difference, netSettlement, statusLabel, tone, saleCount: saleOperations.length, latestReconciliation, periodStartAt: latestCutoff, periodEndAt: new Date().toISOString() };
  }, [actualMachineBalance, commissionMode, commissionPercentage, fixedCommissionFee, reconcileMachineId, selectedReconcileMachine, transactions, reconciliations]);

  const hasReconciliationDifference = Math.abs(reconciliation.difference) >= 0.01;
  const canSaveMachineReconciliation = Boolean(selectedReconcileMachine) && canSettleServiceMachine && !pendingReconciliation && (!hasReconciliationDifference || Boolean(reconcileDecisionReason.trim()));
  const directReconciliationBlocked = reconcileApprovalRequired && reconcileDecisionAction === 'apply_difference';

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
    setActiveTab('settings');
  };

  const createMachine = useMutation({
    mutationFn: async () => ensureOk(await window.daman.createServiceMachine({ code: newCode, name: newName, provider: newProvider, machineNumber: newMachineNumber, agentName: newAgentName, allowNegativeBalance: newAllowNegativeBalance, actorUserId })),
    onSuccess: async () => { setStatus('تم إنشاء ماكينة الخدمات'); setNewCode(''); setNewName(''); setNewProvider(''); setNewMachineNumber(''); setNewAgentName(''); setNewAllowNegativeBalance(false); await refreshOverview(); },
    onError: (e) => setStatus((e as Error).message)
  });

  const updateMachine = useMutation({
    mutationFn: async () => ensureOk(await window.daman.updateServiceMachine({ machineId: editingMachineId, code: editCode, name: editName, provider: editProvider, machineNumber: editMachineNumber, agentName: editAgentName, allowNegativeBalance: editAllowNegativeBalance, actorUserId })),
    onSuccess: async () => { setStatus('تم تحديث بيانات الماكينة'); setEditingMachineId(''); await refreshOverview(); },
    onError: (e) => setStatus((e as Error).message)
  });

  const setMachineActive = useMutation({
    mutationFn: async (input: { machineId: string; isActive: boolean }) => ensureOk(await window.daman.setServiceMachineActive({ ...input, actorUserId })),
    onSuccess: async (_result, vars) => { setStatus(vars.isActive ? 'تمت إعادة تفعيل الماكينة' : 'تمت أرشفة الماكينة'); await refreshOverview(); },
    onError: (e) => setStatus((e as Error).message)
  });

  const deleteMachine = useMutation({
    mutationFn: async (machineId: string) => ensureOk(await window.daman.deleteServiceMachine({ machineId, actorUserId })),
    onSuccess: async () => { setStatus('تم حذف الماكينة'); setEditingMachineId(''); await refreshOverview(); },
    onError: (e) => setStatus((e as Error).message)
  });

  const recharge = useMutation({
    mutationFn: async () => ensureOk(await window.daman.rechargeServiceMachine({ machineId: rechargeMachineId, amount: rechargeAmountValue, cashboxId: rechargeFundingSource === 'cashbox' ? (rechargeCashboxId || undefined) : undefined, fundingSource: rechargeFundingSource, referenceCode: rechargeReferenceCode || undefined, actorUserId })),
    onSuccess: async () => { setStatus('تم شحن رصيد الماكينة'); setRechargeAmount(''); setRechargeReferenceCode(''); setRechargeFundingSource('cashbox'); await refreshOverview(); },
    onError: (e) => setStatus((e as Error).message)
  });

  const sell = useMutation({
    mutationFn: async () => ensureOk(await window.daman.sellServiceMachineBalance({ machineId: saleMachineId, serviceName, amount: saleAmountValue, cashCollected: saleCashCollectedValue, commissionAmount: saleCommissionValue, cashboxId: saleCashboxId || undefined, referenceCode: saleReferenceCode || undefined, actorUserId })),
    onSuccess: async () => { setStatus('تم تسجيل بيع الخدمة'); setServiceName(''); setAmount(''); setCashCollected(''); setCommissionAmount('0'); setSaleReferenceCode(''); await refreshOverview(); },
    onError: (e) => setStatus((e as Error).message)
  });

  const settle = useMutation({
    mutationFn: async () => ensureOk(await window.daman.settleServiceMachineAgent({ machineId: settlementMachineId, amount: settlementAmountValue, cashboxId: settlementKind === 'return_to_agent' ? undefined : (settlementCashboxId || undefined), paymentMethod: 'cash', settlementKind, agentName: settlementAgentName || undefined, referenceCode: settlementReferenceCode || undefined, actorUserId })),
    onSuccess: async () => { setStatus('تم تسجيل سداد المندوب'); setSettlementAmount(''); setSettlementReferenceCode(''); setSettlementKind('cashbox_payment'); await refreshOverview(); },
    onError: (e) => setStatus((e as Error).message)
  });

  const reconcile = useMutation({
    mutationFn: async () => ensureOk(await window.daman.createServiceMachineReconciliation({
      machineId: reconcileMachineId,
      actualBalance: reconciliation.actualBalance,
      commissionMode,
      commissionPercentage: Number(commissionPercentage || 0),
      fixedCommissionFee: Number(fixedCommissionFee || 0),
      decisionAction: hasReconciliationDifference ? reconcileDecisionAction : 'review_only',
      decisionReason: reconcileDecisionReason || reconcileNote || undefined,
      note: reconcileNote || undefined,
      actorUserId
    })),
    onSuccess: async () => { setStatus(reconcileDecisionAction === 'apply_difference' ? 'تم اعتماد الفرق وتعديل رصيد النظام' : 'تم حفظ التسوية للمراجعة'); setActualMachineBalance(''); setReconcileNote(''); setReconcileDecisionReason(''); setReconcileDecisionAction('review_only'); setReconcileApprovalRequired(false); await refreshOverview(); },
    onError: (e) => {
      const message = (e as Error).message;
      setStatus(message);
      if (/تحتاج اعتماد|اعتماد قبل التنفيذ|INTELLIGENCE_ENFORCEMENT_REQUIRED/i.test(message)) {
        setReconcileApprovalRequired(true);
        setReconcileDecisionAction('review_only');
      }
    }
  });

  const approveReconciliation = useMutation({
    mutationFn: async (row: ServiceMachineReconciliationRow) => ensureOk(await window.daman.approveServiceMachineReconciliation({ reconciliationId: row.id, resolutionNote: reviewResolutionNote || row.decisionReason || 'اعتماد مراجعة تسوية ماكينة', actorUserId })),
    onSuccess: async () => { setStatus('تم اعتماد مراجعة التسوية وتعديل رصيد النظام'); setReviewResolutionNote(''); await refreshOverview(); },
    onError: (e) => setStatus((e as Error).message)
  });

  const rejectReconciliation = useMutation({
    mutationFn: async (row: ServiceMachineReconciliationRow) => ensureOk(await window.daman.rejectServiceMachineReconciliation({ reconciliationId: row.id, resolutionNote: reviewResolutionNote || 'رفض فرق التسوية بعد المراجعة', actorUserId })),
    onSuccess: async () => { setStatus('تم رفض مراجعة التسوية بدون تعديل الرصيد'); setReviewResolutionNote(''); await refreshOverview(); },
    onError: (e) => setStatus((e as Error).message)
  });

  const reverse = useMutation({
    mutationFn: async (transactionId: string) => ensureOk(await window.daman.reverseServiceMachineTransaction({ transactionId, actorUserId })),
    onSuccess: async () => { setStatus('تم عكس حركة الماكينة'); await refreshOverview(); },
    onError: (e) => setStatus((e as Error).message)
  });

  const reverseSettlement = useMutation({
    mutationFn: async (settlementId: string) => ensureOk(await window.daman.reverseServiceMachineSettlement({ settlementId, actorUserId })),
    onSuccess: async () => { setStatus('تم عكس سداد المندوب'); await refreshOverview(); },
    onError: (e) => setStatus((e as Error).message)
  });

  const rechargeValidation = useMemo(() => {
    if (!rechargeMachineId) return 'اختر الماكينة أولًا';
    if (rechargeAmountValue <= 0) return 'قيمة الشحن يجب أن تكون أكبر من صفر';
    if (rechargeFundingSource === 'cashbox' && selectedRechargeCashbox && Number(selectedRechargeCashbox.balance ?? 0) + 0.001 < rechargeAmountValue) return 'رصيد الخزنة لا يكفي للشحن';
    return '';
  }, [rechargeMachineId, rechargeAmountValue, rechargeFundingSource, selectedRechargeCashbox]);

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
    if (settlementKind === 'return_to_cashbox' && settlementAmountValue - machineBalance > 0.001) return 'المبلغ أكبر من الرصيد المتبقي على الماكينة';
    return '';
  }, [settlementMachineId, settlementAmountValue, selectedSettlementMachine, selectedSettlementCashbox, settlementKind]);

  if (!canViewServiceMachines) {
    return <ModuleShell title="خدمات ماكينات الدفع" subtitle="نظام تسوية ومراقبة رصيد الماكينات">
      <AlertPanel tone="warning">ليس لديك صلاحية الاطلاع على هذا القسم. الصلاحية المطلوبة: service_machines.view</AlertPanel>
    </ModuleShell>;
  }

  const tabs: Array<{ id: MachineTab; label: string; hint: string }> = [
    { id: 'overview', label: 'نظرة عامة', hint: 'أرصدة ومخاطر' },
    { id: 'reconcile', label: 'تسوية الماكينات', hint: 'فعلي مقابل متوقع' },
    { id: 'operations', label: 'سجل العمليات', hint: 'بيع وشحن وسداد' },
    { id: 'rules', label: 'قواعد العمولة', hint: 'حساب تلقائي' },
    { id: 'settings', label: 'إعدادات الماكينات', hint: 'تعريف وإدارة' }
  ];

  return <ModuleShell title="خدمات ماكينات الدفع" subtitle="نظام رقابة وتسوية: رصيد فعلي على الماكينة، رصيد متوقع من النظام، فرق، وعمولة محسوبة بدل الصفحة المتكدسة القديمة.">
    <div className="mb-5 rounded-3xl border border-slate-800 bg-slate-950/70 p-3">
      <div className="grid gap-2 lg:grid-cols-5">
        {tabs.map((tab) => <button key={tab.id} onClick={() => setActiveTab(tab.id)} className={`rounded-2xl border px-4 py-3 text-right transition ${activeTab === tab.id ? 'border-emerald-500 bg-emerald-500/15 text-emerald-100' : 'border-slate-800 bg-slate-900/80 text-slate-300 hover:border-slate-600'}`}>
          <div className="font-bold">{tab.label}</div>
          <div className="mt-1 text-xs text-slate-500">{tab.hint}</div>
        </button>)}
      </div>
    </div>

    {status ? <div className="mb-4"><AlertPanel tone={status.includes('تم') ? 'success' : 'warning'}>{status}</AlertPanel></div> : null}

    {activeTab === 'overview' ? <div className="space-y-5">
      <FraudFlagsPanel flags={fraudFlags} />
      <StatGrid items={[
        { label: 'عدد الماكينات', value: machines.length },
        { label: 'الرصيد المتوقع بالنظام', value: formatMoney(machines.reduce((sum, row) => sum + Number(row.balance || 0), 0)) },
        { label: 'إجمالي الكاش المحصل', value: formatMoney(Number(summary.totalCash || 0)) },
        { label: 'إجمالي العمولة المسجلة', value: formatMoney(Number(summary.totalCommission || 0)) }
      ]} />
      <StatGrid items={[
        { label: 'الرصيد المشحون', value: formatMoney(Number(summary.totalRecharged || 0)) },
        { label: 'الرصيد المستهلك', value: formatMoney(Number(summary.totalConsumed || 0)) },
        { label: 'ذمة المندوب', value: formatMoney(Number(summary.agentLedgerBalance || summary.outstandingPayable || 0)) },
        { label: 'حركات السداد', value: summary.settlementCount }
      ]} />
      <AlertPanel tone="neutral">هذه الصفحة لم تعد مكانًا لرمي كل النماذج. الإدخال في تبويب الإعدادات، المقارنة في التسوية، والسجل في العمليات.</AlertPanel>
      <TableShell headers={['الماكينة', 'المزود', 'الرصيد المتوقع', 'المستهلك', 'الكاش المحصل', 'العمولة', 'ذمة المندوب', 'الحالة']} emptyText="لا توجد ماكينات" rows={machines.map((machine: ServiceMachineRow) => [
        machine.name,
        machine.provider || '—',
        formatMoney(Number(machine.balance || 0)),
        formatMoney(Number(machine.totalConsumed || 0)),
        formatMoney(transactions.filter((row) => row.machineId === machine.id && row.status === 'posted').reduce((sum, row) => sum + Number(row.cashCollected || 0), 0)),
        formatMoney(transactions.filter((row) => row.machineId === machine.id && row.status === 'posted').reduce((sum, row) => sum + Number(row.commissionAmount || 0), 0)),
        formatMoney(Number(machine.agentLedgerBalance || machine.outstandingPayable || 0)),
        Number(machine.isActive ?? 1) === 1 ? 'نشطة' : 'موقفة'
      ])} />
    </div> : null}

    {activeTab === 'reconcile' ? <div className="grid gap-5 xl:grid-cols-[0.9fr_1.1fr]">
      <FraudFlagsPanel flags={machineFraudFlags} />
      <div className={`${cardClass} space-y-4`}>
        <div>
          <h3 className={sectionTitleClass}>تسوية ماكينة</h3>
          <p className="mt-1 text-sm text-slate-400">أدخل الرصيد الفعلي الموجود على الماكينة. النظام يقارنه مع الرصيد المتوقع ويحسب العمولة تلقائيًا من إجمالي التحصيل.</p>
        </div>
        <select className={inputClass} value={reconcileMachineId} onChange={(e) => { setReconcileMachineId(e.target.value); setActualMachineBalance(''); setReconcileDecisionReason(''); setReconcileDecisionAction('review_only'); setReconcileApprovalRequired(false); }}>
          <option value="">اختر الماكينة</option>
          {machines.map((machine) => <option key={machine.id} value={machine.id}>{machineLabel(machine)}</option>)}
        </select>
        <input className={inputClass} type="number" value={actualMachineBalance} onChange={(e) => { setActualMachineBalance(e.target.value); setReconcileApprovalRequired(false); }} placeholder="الرصيد الفعلي على الماكينة" />
        <textarea className={`${inputClass} min-h-[76px]`} value={reconcileNote} onChange={(e) => setReconcileNote(e.target.value)} placeholder="ملاحظة عامة على التسوية" />
        {hasReconciliationDifference ? <div className="space-y-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3">
          <div className="text-sm font-bold text-amber-100">قرار فرق التسوية إجباري</div>
          <div className="grid gap-2 md:grid-cols-2">
            <button type="button" onClick={() => { setReconcileDecisionAction('review_only'); setReconcileApprovalRequired(false); }} className={`rounded-xl border px-3 py-2 text-sm font-bold transition ${reconcileDecisionAction === 'review_only' ? 'border-amber-400 bg-amber-400/15 text-amber-100' : 'border-slate-700 bg-slate-900 text-slate-300'}`}>حفظ للمراجعة فقط</button>
            <button type="button" disabled={reconcileApprovalRequired} onClick={() => setReconcileDecisionAction('apply_difference')} className={`rounded-xl border px-3 py-2 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-40 ${reconcileDecisionAction === 'apply_difference' ? 'border-emerald-400 bg-emerald-400/15 text-emerald-100' : 'border-slate-700 bg-slate-900 text-slate-300'}`}>اعتماد الفرق وتعديل رصيد النظام</button>
          </div>
          <textarea className={`${inputClass} min-h-[70px]`} value={reconcileDecisionReason} onChange={(e) => setReconcileDecisionReason(e.target.value)} placeholder="سبب القرار إجباري: تحصيل غير مسجل / خطأ سابق / مراجعة لاحقة" />
          <AlertPanel tone={reconcileDecisionAction === 'apply_difference' ? 'warning' : 'neutral'}>
            {reconcileDecisionAction === 'apply_difference'
              ? `سيتم تعديل رصيد النظام بمقدار ${formatMoney(reconciliation.difference)} ليطابق الرصيد الفعلي، مع تسجيل Journal وAudit.`
              : 'سيتم حفظ الفرق كمراجعة فقط بدون تعديل رصيد النظام.'}
          </AlertPanel>
        </div> : null}
        {reconcileApprovalRequired ? <AlertPanel tone="warning">تم إغلاق التنفيذ المباشر لهذه التسوية. المطلوب الآن اعتمادها من لوحة المخاطر ثم تشغيل Replay، أو حفظها كمراجعة فقط بدون تعديل الرصيد.</AlertPanel> : null}
        {pendingReconciliation ? <AlertPanel tone="warning">توجد تسوية معلقة لهذه الماكينة منذ {formatDateTime(pendingReconciliation.createdAt)}. يجب اعتمادها أو رفضها قبل فتح تسوية جديدة.</AlertPanel> : null}
        <AlertPanel tone={selectedReconcileMachine ? (reconciliation.tone as 'success' | 'warning' | 'neutral') : 'warning'}>
          {selectedReconcileMachine ? `الحالة: ${reconciliation.statusLabel} — الفرق: ${formatMoney(reconciliation.difference)} — الفترة: ${reconciliation.periodStartAt ? formatDateTime(reconciliation.periodStartAt) : 'من البداية'} ← الآن` : 'اختر ماكينة لعرض المقارنة.'}
        </AlertPanel>
        <button className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white disabled:opacity-50" disabled={!canSaveMachineReconciliation || directReconciliationBlocked || reconcile.isPending} onClick={() => reconcile.mutate()}>{hasReconciliationDifference ? (reconcileDecisionAction === 'apply_difference' ? 'اعتماد الفرق وحفظ التسوية' : 'حفظ كمراجعة فقط') : 'حفظ تسوية متطابقة'}</button>
      </div>

      <div className={`${cardClass} space-y-4`}>
        <h3 className={sectionTitleClass}>نتيجة المقارنة</h3>
        <StatGrid items={[
          { label: 'الرصيد المتوقع', value: formatMoney(reconciliation.expectedBalance) },
          { label: 'الرصيد الفعلي', value: formatMoney(reconciliation.actualBalance) },
          { label: 'الفرق', value: formatMoney(reconciliation.difference) },
          { label: 'الحالة', value: reconciliation.statusLabel }
        ]} />
        <StatGrid items={[
          { label: 'إجمالي المحصل', value: formatMoney(reconciliation.collectedAmount) },
          { label: 'عدد عمليات البيع', value: reconciliation.saleCount },
          { label: 'العمولة المحسوبة', value: formatMoney(reconciliation.commission) },
          { label: 'الصافي بعد العمولة', value: formatMoney(reconciliation.netSettlement) }
        ]} />
        <TableShell headers={['الوقت', 'الخدمة', 'القيمة', 'الكاش', 'العمولة', 'المرجع']} emptyText="لا توجد عمليات بيع لهذه الماكينة" rows={transactions.filter((row) => row.machineId === reconcileMachineId && row.txType === 'sale').slice(0, 80).map((row) => [
          formatDateTime(row.createdAt),
          row.serviceName || 'خدمة',
          formatMoney(Number(row.amount || 0)),
          formatMoney(Number(row.cashCollected || 0)),
          formatMoney(Number(row.commissionAmount || 0)),
          row.referenceCode || '—'
        ])} />
        <div className="grid gap-3 md:grid-cols-[1fr_auto_auto]">
          <input className={inputClass} value={reviewResolutionNote} onChange={(e) => setReviewResolutionNote(e.target.value)} placeholder="سبب اعتماد/رفض مراجعة معلقة" />
          <span className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-400">المراجعات المعلقة لا تُعدل الرصيد حتى يتم اعتمادها</span>
        </div>
        <TableShell headers={['وقت التسوية', 'الفترة', 'المتوقع', 'الفعلي', 'الفرق', 'القرار', 'أثر الرصيد', 'Journal', 'الحالة', 'إجراء']} emptyText="لا توجد تسويات محفوظة لهذه الماكينة" rows={reconciliations.filter((row) => row.machineId === reconcileMachineId).slice(0, 20).map((row) => [
          formatDateTime(row.createdAt),
          <span className="text-xs text-slate-400">{row.periodStartAt ? formatDateTime(row.periodStartAt) : 'من البداية'} ← {row.periodEndAt ? formatDateTime(row.periodEndAt) : 'الآن'}</span>,
          formatMoney(Number(row.expectedBalance || 0)),
          formatMoney(Number(row.actualBalance || 0)),
          formatMoney(Number(row.differenceAmount || 0)),
          row.decisionStatus === 'matched' ? 'متطابقة' : row.decisionStatus === 'review_pending' ? 'مراجعة فقط' : row.decisionStatus === 'surplus_applied' ? 'زيادة معتمدة' : row.decisionStatus === 'shortage_applied' ? 'عجز معتمد' : '—',
          formatMoney(Number(row.balanceAdjustmentAmount || 0)),
          row.journalId ? `Journal: ${String(row.journalId).slice(0, 8)}` : (row.resolutionJournalId ? `Journal: ${String(row.resolutionJournalId).slice(0, 8)}` : '—'),
          row.reviewStatus === 'pending' ? 'معلقة' : row.reviewStatus === 'approved' ? 'معتمدة' : row.reviewStatus === 'rejected' ? 'مرفوضة' : (row.status === 'matched' ? 'متطابق' : row.status === 'shortage' ? 'عجز' : 'زيادة'),
          row.reviewStatus === 'pending' ? <div className="flex flex-wrap gap-2"><button className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-bold text-white" onClick={() => approveReconciliation.mutate(row)}>اعتماد</button><button className="rounded-lg bg-rose-600 px-3 py-1 text-xs font-bold text-white" onClick={() => rejectReconciliation.mutate(row)}>رفض</button></div> : '—'
        ])} />
      </div>
    </div> : null}

    {activeTab === 'rules' ? <div className="grid gap-5 xl:grid-cols-2">
      <div className={`${cardClass} space-y-4`}>
        <h3 className={sectionTitleClass}>قواعد العمولة</h3>
        <select className={inputClass} value={commissionMode} onChange={(e) => setCommissionMode(e.target.value as CommissionRuleMode)}>
          <option value="percentage">نسبة من إجمالي التحصيل</option>
          <option value="fixed_per_tx">مبلغ ثابت لكل عملية</option>
          <option value="hybrid">نسبة + مبلغ ثابت</option>
        </select>
        <div className="grid gap-3 md:grid-cols-2">
          <input className={inputClass} type="number" value={commissionPercentage} onChange={(e) => setCommissionPercentage(e.target.value)} placeholder="النسبة %" />
          <input className={inputClass} type="number" value={fixedCommissionFee} onChange={(e) => setFixedCommissionFee(e.target.value)} placeholder="مبلغ ثابت لكل عملية" />
        </div>
        <AlertPanel tone="neutral">هذه قواعد حساب فورية داخل الواجهة. الحفظ كقواعد دائمة لكل مزود يحتاج جدول commission_rules، لكن الحساب نفسه جاهز ومربوط بتبويب التسوية.</AlertPanel>
      </div>
      <div className={`${cardClass} space-y-4`}>
        <h3 className={sectionTitleClass}>معاينة القاعدة الحالية</h3>
        <StatGrid items={[
          { label: 'إجمالي التحصيل المختار', value: formatMoney(reconciliation.collectedAmount) },
          { label: 'عدد العمليات', value: reconciliation.saleCount },
          { label: 'العمولة', value: formatMoney(reconciliation.commission) },
          { label: 'الصافي', value: formatMoney(reconciliation.netSettlement) }
        ]} />
      </div>
    </div> : null}

    {activeTab === 'operations' ? <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <div>
          <h3 className={sectionTitleClass}>سجل العمليات</h3>
          <p className="text-sm text-slate-400">هنا فقط السجل والتقارير، بدون فورمات إدخال.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="rounded-xl border border-slate-700 px-3 py-2 text-sm disabled:opacity-50" onClick={() => report.refetch()} disabled={report.isFetching}>تحديث التقرير</button>
          <button className="rounded-xl border border-emerald-700 px-3 py-2 text-sm text-emerald-200 disabled:opacity-50" disabled={!canExportServiceMachines} onClick={async () => { const result = await window.daman.exportServiceMachinesReportCsv(reportFilters); setExportMessage(result.ok ? 'تم تصدير CSV لتقرير الماكينات' : (result.error || 'فشل تصدير CSV')); }}>تصدير CSV</button>
          <button className="rounded-xl border border-sky-700 px-3 py-2 text-sm text-sky-200 disabled:opacity-50" disabled={!canExportServiceMachines} onClick={async () => { const result = await window.daman.exportServiceMachinesReportPdf(reportFilters); setExportMessage(result.ok ? 'تم تصدير PDF لتقرير الماكينات' : (result.error || 'فشل تصدير PDF')); }}>تصدير PDF</button>
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-5">
        <input className={inputClass} type="date" value={reportFilters.from ?? ''} onChange={(e) => setReportFilters((prev) => ({ ...prev, from: e.target.value || undefined }))} />
        <input className={inputClass} type="date" value={reportFilters.to ?? ''} onChange={(e) => setReportFilters((prev) => ({ ...prev, to: e.target.value || undefined }))} />
        <select className={inputClass} value={reportFilters.machineId ?? ''} onChange={(e) => setReportFilters((prev) => ({ ...prev, machineId: e.target.value || undefined }))}><option value="">كل الماكينات</option>{machines.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select>
        <select className={inputClass} value={reportFilters.cashboxId ?? ''} onChange={(e) => setReportFilters((prev) => ({ ...prev, cashboxId: e.target.value || undefined }))}><option value="">كل الخزن</option>{cashboxes.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select>
        <select className={inputClass} value={reportFilters.status ?? 'all'} onChange={(e) => setReportFilters((prev) => ({ ...prev, status: e.target.value as ServiceMachinesReportFilters['status'] }))}><option value="all">كل الحالات</option><option value="posted">الفعالة فقط</option><option value="reversed">الأصول المعكوسة فقط</option></select>
      </div>
      {exportMessage ? <AlertPanel tone={exportMessage.includes('تم') ? 'success' : 'warning'}>{exportMessage}</AlertPanel> : null}
      <StatGrid items={[
        { label: 'العمليات الفعالة', value: reportData.summary.effectiveOperationCount },
        { label: 'الأصول المعكوسة', value: reportData.summary.reversedSourceCount },
        { label: 'صافي الكاش', value: formatMoney(Number(reportData.summary.totalCashCollected || 0)) },
        { label: 'صافي العمولة', value: formatMoney(Number(reportData.summary.totalCommission || 0)) }
      ]} />
      <TableShell headers={['الوقت', 'الماكينة', 'الخدمة/النوع', 'مصدر الشحن', 'الخزنة', 'القيمة', 'الكاش', 'العمولة', 'ذمة المندوب', 'المرجع', 'الحالة', 'إجراء']} emptyText="لا توجد حركات" rows={transactions.map((row: ServiceMachineTransactionRow) => [
        formatDateTime(row.createdAt), row.machineName, row.txType === 'sale' ? (row.serviceName || 'خدمة') : row.txType === 'recharge' ? 'شحن رصيد' : 'عكس', row.fundingSource === 'agent' ? 'مندوب' : row.txType === 'recharge' ? 'خزنة' : '—', row.cashboxName || '—', formatMoney(Number(row.amount || 0)), formatMoney(Number(row.cashCollected || 0)), formatMoney(Number(row.commissionAmount || 0)), formatMoney(Number(row.agentLedgerDelta || 0)), row.referenceCode || '—', row.status, row.status === 'posted' && (row.txType === 'sale' || row.txType === 'recharge') && canReverseServiceMachine ? <button onClick={() => reverse.mutate(row.id)} className="rounded-xl border border-amber-700 px-3 py-1 text-xs text-amber-200">عكس</button> : '—'
      ])} />
      <TableShell headers={['الوقت', 'الماكينة', 'نوع التسوية', 'الخزنة', 'المبلغ', 'أثر الماكينة', 'ذمة المندوب', 'المرجع', 'الحالة', 'إجراء']} emptyText="لا توجد تسويات" rows={settlements.map((row: ServiceMachineSettlementRow) => [
        formatDateTime(row.createdAt), row.machineName, row.settlementKind === 'cashbox_payment' ? 'سداد من الخزنة' : row.settlementKind === 'return_to_agent' ? 'استرداد للمندوب' : row.settlementKind === 'return_to_cashbox' ? 'تحويل للخزنة' : row.paymentMethod, row.cashboxName || '—', formatMoney(Number(row.amount || 0)), formatMoney(Number(row.machineDelta || 0)), formatMoney(Number(row.agentLedgerDelta || 0)), row.referenceCode || '—', row.status, row.status === 'posted' && canReverseServiceMachine ? <button onClick={() => reverseSettlement.mutate(row.id)} className="rounded-xl border border-amber-700 px-3 py-1 text-xs text-amber-200">عكس</button> : '—'
      ])} />
    </div> : null}

    {activeTab === 'settings' ? <div className="space-y-5">
      <div className="grid gap-5 xl:grid-cols-2">
        <div className={`${cardClass} space-y-3`}>
          <h3 className={sectionTitleClass}>تعريف ماكينة</h3>
          <div className="grid gap-3 md:grid-cols-2"><input className={inputClass} value={newCode} onChange={(e) => setNewCode(e.target.value)} placeholder="كود الماكينة" /><input className={inputClass} value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="اسم الماكينة" /></div>
          <div className="grid gap-3 md:grid-cols-2"><input className={inputClass} value={newProvider} onChange={(e) => setNewProvider(e.target.value)} placeholder="اسم المزود" /><input className={inputClass} value={newMachineNumber} onChange={(e) => setNewMachineNumber(e.target.value)} placeholder="رقم الماكينة" /></div>
          <input className={inputClass} value={newAgentName} onChange={(e) => setNewAgentName(e.target.value)} placeholder="اسم المندوب/المسؤول" />
          <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={newAllowNegativeBalance} onChange={(e) => setNewAllowNegativeBalance(e.target.checked)} /> السماح برصيد سالب</label>
          {!canCreateServiceMachine ? <AlertPanel tone="warning">ليس لديك صلاحية تعريف ماكينات الخدمات.</AlertPanel> : null}
          <button className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white disabled:opacity-50" disabled={createMachine.isPending || !canCreateServiceMachine || !newCode || !newName || !newProvider} onClick={() => createMachine.mutate()}>حفظ الماكينة</button>
        </div>

        <div className={`${cardClass} space-y-3`}>
          <h3 className={sectionTitleClass}>شحن رصيد</h3>
          <div className="grid gap-3 md:grid-cols-3"><select className={inputClass} value={rechargeMachineId} onChange={(e) => setRechargeMachineId(e.target.value)}><option value="">اختر الماكينة</option>{activeMachines.map((machine) => <option key={machine.id} value={machine.id}>{machine.name}</option>)}</select><select className={inputClass} value={rechargeFundingSource} onChange={(e) => setRechargeFundingSource(e.target.value as 'cashbox' | 'agent')}><option value="cashbox">تمويل من الخزنة</option><option value="agent">تمويل من المندوب</option></select><select className={inputClass} value={rechargeCashboxId} onChange={(e) => setRechargeCashboxId(e.target.value)} disabled={rechargeFundingSource === 'agent'}><option value="">الخزنة الافتراضية</option>{cashboxes.map((cashbox) => <option key={cashbox.id} value={cashbox.id}>{cashbox.name}</option>)}</select></div>
          <div className="grid gap-3 md:grid-cols-2"><input className={inputClass} type="number" value={rechargeAmount} onChange={(e) => setRechargeAmount(e.target.value)} placeholder="قيمة الشحن" /><input className={inputClass} value={rechargeReferenceCode} onChange={(e) => setRechargeReferenceCode(e.target.value)} placeholder="رقم المرجع" /></div>
          <AlertPanel tone={rechargeValidation ? 'warning' : 'neutral'}>{rechargeValidation || `رصيد الماكينة بعد الشحن: ${formatMoney(Number(selectedRechargeMachine?.balance ?? 0) + rechargeAmountValue)}`}</AlertPanel>
          <button className="rounded-xl bg-sky-600 px-4 py-2 font-bold text-white disabled:opacity-50" disabled={recharge.isPending || !canRechargeServiceMachine || !!rechargeValidation} onClick={() => recharge.mutate()}>تسجيل الشحن</button>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <div className={`${cardClass} space-y-3`}>
          <h3 className={sectionTitleClass}>بيع خدمة من رصيد الماكينة</h3>
          <div className="grid gap-3 md:grid-cols-2"><select className={inputClass} value={saleMachineId} onChange={(e) => setSaleMachineId(e.target.value)}><option value="">اختر الماكينة</option>{activeMachines.map((machine) => <option key={machine.id} value={machine.id}>{machine.name}</option>)}</select><select className={inputClass} value={saleCashboxId} onChange={(e) => setSaleCashboxId(e.target.value)}><option value="">الخزنة الافتراضية</option>{cashboxes.map((cashbox) => <option key={cashbox.id} value={cashbox.id}>{cashbox.name}</option>)}</select></div>
          <input className={inputClass} value={serviceName} onChange={(e) => setServiceName(e.target.value)} placeholder="نوع الخدمة" />
          <div className="grid gap-3 md:grid-cols-2"><input className={inputClass} type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="قيمة الخدمة من الرصيد" /><input className={inputClass} type="number" value={cashCollected} onChange={(e) => setCashCollected(e.target.value)} placeholder="الكاش المحصل" /></div>
          <div className="grid gap-3 md:grid-cols-2"><input className={inputClass} type="number" value={commissionAmount} onChange={(e) => setCommissionAmount(e.target.value)} placeholder="العمولة/الربح" /><input className={inputClass} value={saleReferenceCode} onChange={(e) => setSaleReferenceCode(e.target.value)} placeholder="رقم العملية" /></div>
          <AlertPanel tone={saleValidation ? 'warning' : 'neutral'}>{saleValidation || `رصيد الماكينة بعد العملية: ${formatMoney(Number(selectedSaleMachine?.balance ?? 0) - saleAmountValue)} | رصيد الخزنة بعد التحصيل: ${formatMoney(Number(selectedSaleCashbox?.balance ?? 0) + saleCashCollectedValue)}`}</AlertPanel>
          <button className="rounded-xl bg-violet-600 px-4 py-2 font-bold text-white disabled:opacity-50" disabled={sell.isPending || !canSellServiceMachine || !!saleValidation} onClick={() => sell.mutate()}>تسجيل الخدمة</button>
        </div>

        <div className={`${cardClass} space-y-3`}>
          <h3 className={sectionTitleClass}>سداد / استرداد</h3>
          <div className="grid gap-3 md:grid-cols-3"><select className={inputClass} value={settlementMachineId} onChange={(e) => { setSettlementMachineId(e.target.value); const machine = machines.find((row) => row.id === e.target.value); setSettlementAgentName(String(machine?.agentName ?? '')); }}><option value="">اختر الماكينة</option>{activeMachines.map((machine) => <option key={machine.id} value={machine.id}>{machine.name}</option>)}</select><select className={inputClass} value={settlementKind} onChange={(e) => setSettlementKind(e.target.value as SettlementKind)}><option value="cashbox_payment">سداد للمندوب من الخزنة</option><option value="return_to_agent">استرداد رصيد للمندوب</option><option value="return_to_cashbox">استرداد رصيد للخزنة</option></select><select className={inputClass} value={settlementCashboxId} onChange={(e) => setSettlementCashboxId(e.target.value)} disabled={settlementKind === 'return_to_agent'}><option value="">الخزنة الافتراضية</option>{cashboxes.map((cashbox) => <option key={cashbox.id} value={cashbox.id}>{cashbox.name}</option>)}</select></div>
          <div className="grid gap-3 md:grid-cols-2"><input className={inputClass} type="number" value={settlementAmount} onChange={(e) => setSettlementAmount(e.target.value)} placeholder="قيمة التسوية" /><input className={inputClass} value={settlementAgentName} onChange={(e) => setSettlementAgentName(e.target.value)} placeholder="اسم المندوب" /></div>
          <input className={inputClass} value={settlementReferenceCode} onChange={(e) => setSettlementReferenceCode(e.target.value)} placeholder="رقم المرجع/الإيصال" />
          <AlertPanel tone={settlementValidation ? 'warning' : 'neutral'}>{settlementValidation || 'التسوية جاهزة للتسجيل.'}</AlertPanel>
          <button className="rounded-xl bg-amber-600 px-4 py-2 font-bold text-white disabled:opacity-50" disabled={settle.isPending || !canSettleServiceMachine || !!settlementValidation} onClick={() => settle.mutate()}>تسجيل السداد</button>
        </div>
      </div>

      <TableShell headers={['الماكينة', 'الرقم', 'المزود', 'المندوب', 'الرصيد الحالي', 'المستهلك', 'ذمة المندوب', 'الحالة', 'إدارة']} emptyText="لا توجد ماكينات" rows={machines.map((machine: ServiceMachineRow) => [
        machine.name, machine.machineNumber || '—', machine.provider, machine.agentName || '—', formatMoney(Number(machine.balance || 0)), formatMoney(Number(machine.totalConsumed || 0)), formatMoney(Number(machine.agentLedgerBalance || machine.outstandingPayable || 0)), Number(machine.isActive ?? 1) === 1 ? 'نشطة' : 'موقفة', <div className="flex flex-wrap gap-2">{canEditServiceMachine ? <button onClick={() => startEditMachine(machine)} className="rounded-xl border border-slate-700 px-3 py-1 text-xs text-slate-200">تعديل</button> : null}{canArchiveServiceMachine ? <button onClick={() => { if (window.confirm(Number(machine.isActive ?? 1) === 1 ? 'أرشفة الماكينة؟' : 'إعادة تفعيل الماكينة؟')) setMachineActive.mutate({ machineId: machine.id, isActive: Number(machine.isActive ?? 1) !== 1 }); }} className="rounded-xl border border-amber-700 px-3 py-1 text-xs text-amber-200">{Number(machine.isActive ?? 1) === 1 ? 'أرشفة' : 'تفعيل'}</button> : null}{canDeleteServiceMachine ? <button onClick={() => { if (window.confirm('حذف الماكينة نهائيًا؟')) deleteMachine.mutate(machine.id); }} className="rounded-xl border border-rose-700 px-3 py-1 text-xs text-rose-200">حذف</button> : null}</div>
      ])} />

      {editingMachine ? <div className={`${cardClass} space-y-3`}>
        <div className="flex items-center justify-between"><h3 className={sectionTitleClass}>تعديل بيانات الماكينة</h3><button className="rounded-xl border border-slate-700 px-3 py-2 text-sm" onClick={() => setEditingMachineId('')}>إغلاق</button></div>
        <div className="grid gap-3 md:grid-cols-2"><input className={inputClass} value={editCode} onChange={(e) => setEditCode(e.target.value)} placeholder="كود الماكينة" /><input className={inputClass} value={editName} onChange={(e) => setEditName(e.target.value)} placeholder="اسم الماكينة" /></div>
        <div className="grid gap-3 md:grid-cols-2"><input className={inputClass} value={editProvider} onChange={(e) => setEditProvider(e.target.value)} placeholder="اسم المزود" /><input className={inputClass} value={editMachineNumber} onChange={(e) => setEditMachineNumber(e.target.value)} placeholder="رقم الماكينة" /></div>
        <input className={inputClass} value={editAgentName} onChange={(e) => setEditAgentName(e.target.value)} placeholder="اسم المندوب/المسؤول" />
        <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={editAllowNegativeBalance} onChange={(e) => setEditAllowNegativeBalance(e.target.checked)} /> السماح برصيد سالب</label>
        <button className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white disabled:opacity-50" disabled={updateMachine.isPending || !canEditServiceMachine || !editCode || !editName || !editProvider} onClick={() => updateMachine.mutate()}>حفظ التعديلات</button>
      </div> : null}
    </div> : null}
  </ModuleShell>;
}
