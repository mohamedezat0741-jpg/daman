import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useAuth } from '@ui/auth/AuthContext';
import type { CashboxOverview, CustomerRow, RepairsOverview, TerminalRow, WalletsOverview } from '@shared/types/ipc';
import { AlertPanel, ModuleShell, StatGrid, TableShell, formatMoney, formatDateTime } from '../common/ModuleShell'

type StatusTone = 'neutral' | 'success' | 'warning' | 'error';

type RepairStatus = 'diagnosing' | 'repairing' | 'ready' | 'delivered';
type PaymentMethod = 'cash' | 'card' | 'wallet';

const REPAIR_STATUS_OPTIONS: Array<{ value: RepairStatus; label: string; description: string }> = [
  { value: 'diagnosing', label: 'قيد الفحص', description: 'الجهاز تحت الفحص وتحديد سبب العطل.' },
  { value: 'repairing', label: 'قيد الصيانة', description: 'بدأ التنفيذ الفعلي للإصلاح أو الاستبدال.' },
  { value: 'ready', label: 'جاهز للتسليم', description: 'تم الانتهاء والجهاز جاهز للاستلام.' },
  { value: 'delivered', label: 'تم التسليم', description: 'تم تسليم الجهاز وإغلاق الطلب.' }
];

function getRepairStatusLabel(status: string | null | undefined) {
  return REPAIR_STATUS_OPTIONS.find((option) => option.value === status)?.label ?? (status || '—');
}


function normalizeAmount(value: string) {
  return Number(value || 0);
}

export function RepairsPage() {
  const queryClient = useQueryClient();
  const [customerId, setCustomerId] = useState('cust-vip');
  const [deviceName, setDeviceName] = useState('');
  const [issueDescription, setIssueDescription] = useState('');
  const [estimatedCost, setEstimatedCost] = useState('0');
  const [depositAmount, setDepositAmount] = useState('0');
  const [repairId, setRepairId] = useState('');
  const [newStatus, setNewStatus] = useState<RepairStatus>('diagnosing');
  const [paymentAmount, setPaymentAmount] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [paymentCashboxId, setPaymentCashboxId] = useState('cashbox-main');
  const [paymentWalletId, setPaymentWalletId] = useState('wallet-vodafone');
  const [paymentTerminalId, setPaymentTerminalId] = useState('');
  const [status, setStatus] = useState<{ tone: StatusTone; message: string } | null>(null);
  const { session } = useAuth();
  const actorUserId = session?.user?.id ?? '';

  const { data, isError, error } = useQuery({ queryKey: ['repairs'], queryFn: async () => {
    const result = await window.daman.listRepairs();
    if (!result.ok) throw new Error(result.error);
    return result.data as RepairsOverview;
  }});

  const { data: customersData } = useQuery({ queryKey: ['customers', 'repairs-form'], queryFn: async () => {
    const result = await window.daman.listCustomers('');
    if (!result.ok) throw new Error(result.error);
    const payload = result.data;
    return Array.isArray(payload) ? payload : payload?.items ?? [];
  }});

  const { data: cashboxesData } = useQuery({ queryKey: ['cashbox-overview'], queryFn: async () => {
    const result = await window.daman.getCashboxOverview();
    if (!result.ok) throw new Error(result.error);
    return result.data as CashboxOverview;
  }});

  const { data: walletsData } = useQuery({ queryKey: ['wallets'], queryFn: async () => {
    const result = await window.daman.listWallets();
    if (!result.ok) throw new Error(result.error);
    return result.data as WalletsOverview;
  }});

  const { data: terminalsData } = useQuery({ queryKey: ['terminals'], queryFn: async () => {
    const result = await window.daman.listTerminals();
    if (!result.ok) throw new Error(result.error);
    return result.data as TerminalRow[];
  }});

  const repairs = data?.items ?? [];
  const history = data?.history ?? [];
  const payments = data?.payments ?? [];
  const cashboxes = cashboxesData?.cashboxes ?? [];
  const wallets = walletsData?.wallets ?? [];
  const terminals = terminalsData ?? [];
  const customers = customersData ?? [];

  const selectedRepair = useMemo(() => repairs.find((row) => row.id === repairId || row.repairNo === repairId), [repairs, repairId]);
  const selectedCustomer = useMemo(() => customers.find((row) => row.id === customerId), [customers, customerId]);
  const estimatedCostNumber = normalizeAmount(estimatedCost);
  const depositAmountNumber = normalizeAmount(depositAmount);
  const paymentAmountNumber = normalizeAmount(paymentAmount);

  const createRepairIssue = useMemo(() => {
    if (!deviceName.trim()) return 'اسم الجهاز مطلوب';
    if (!issueDescription.trim()) return 'وصف العطل مطلوب';
    if (estimatedCostNumber <= 0) return 'التكلفة التقديرية يجب أن تكون أكبر من صفر';
    if (depositAmountNumber < 0) return 'العربون لا يمكن أن يكون سالبًا';
    if (depositAmountNumber > estimatedCostNumber) return 'العربون لا يمكن أن يتجاوز التكلفة التقديرية';
    return null;
  }, [depositAmountNumber, deviceName, estimatedCostNumber, issueDescription]);

  const changeStatusIssue = useMemo(() => {
    if (!selectedRepair) return 'اختر أمر صيانة أولًا';
    if (selectedRepair.status === newStatus) return 'الحالة الحالية مطابقة للحالة المطلوبة';
    return null;
  }, [newStatus, selectedRepair]);

  const addPaymentIssue = useMemo(() => {
    if (!selectedRepair) return 'اختر أمر صيانة أولًا';
    if (paymentAmountNumber <= 0) return 'مبلغ التحصيل يجب أن يكون أكبر من صفر';
    if (paymentAmountNumber > Number(selectedRepair.remainingAmount ?? 0)) return 'الدفعة أكبر من المتبقي على أمر الصيانة';
    if (paymentMethod === 'wallet' && !paymentWalletId) return 'اختر المحفظة قبل تسجيل الدفعة';
    if (paymentMethod === 'card' && !paymentTerminalId) return 'اختر ماكينة الدفع قبل تسجيل الدفعة';
    return null;
  }, [paymentAmountNumber, paymentMethod, paymentTerminalId, paymentWalletId, selectedRepair]);

  const createRepair = useMutation({ mutationFn: async () => {
    if (createRepairIssue) throw new Error(createRepairIssue);
    if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
    const result = await window.daman.createRepair({
      customerId,
      deviceName,
      issueDescription,
      estimatedCost: estimatedCostNumber,
      depositAmount: depositAmountNumber,
      actorUserId
    });
    if (!result.ok) throw new Error(result.error);
    return result.data;
  }, onSuccess: async (payload) => {
    const printResult = await window.daman.printDocument({
      kind: 'repair-order',
      title: `استلام صيانة ${payload.repairNo}`,
      payload: {
        repairNo: payload.repairNo,
        publicTrackingCode: payload.publicTrackingCode,
        createdAt: new Date().toISOString(),
        customerName: selectedCustomer?.name ?? 'عميل غير معروف',
        customerPhone: selectedCustomer?.phone ?? selectedCustomer?.whatsapp ?? null,
        deviceName,
        issueDescription,
        status: 'received',
        estimatedCost: estimatedCostNumber,
        depositAmount: depositAmountNumber,
        remainingAmount: Math.max(0, estimatedCostNumber - depositAmountNumber)
      }
    });
    setDeviceName('');
    setIssueDescription('');
    setEstimatedCost('0');
    setDepositAmount('0');
    setRepairId(payload.repairId);
    setStatus({ tone: printResult.ok ? 'success' : 'warning', message: printResult.ok ? `تم إنشاء أمر الصيانة ${payload.repairNo}.` : `تم إنشاء أمر الصيانة ${payload.repairNo} لكن الطباعة فشلت: ${printResult.error}` });
    await queryClient.invalidateQueries({ queryKey: ['repairs'] });
  }, onError: (mutationError) => setStatus({ tone: 'error', message: (mutationError as Error).message }) });

  const changeStatus = useMutation({ mutationFn: async () => {
    if (changeStatusIssue) throw new Error(changeStatusIssue);
    if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
    const result = await window.daman.changeRepairStatus({ repairId: selectedRepair.id, newStatus, actorUserId });
    if (!result.ok) throw new Error(result.error);
    return result.data;
  }, onSuccess: () => {
    setStatus({ tone: 'success', message: 'تم تحديث حالة الصيانة.' });
    void queryClient.invalidateQueries({ queryKey: ['repairs'] });
  }, onError: (mutationError) => setStatus({ tone: 'error', message: (mutationError as Error).message }) });

  const printSelectedRepair = async () => {
    if (!selectedRepair) return;
    const printResult = await window.daman.printDocument({
      kind: 'repair-order',
      title: `استلام صيانة ${selectedRepair.repairNo}`,
      payload: {
        repairNo: selectedRepair.repairNo,
        publicTrackingCode: selectedRepair.publicTrackingCode,
        createdAt: selectedRepair.createdAt,
        customerName: selectedRepair.customerName,
        customerPhone: null,
        deviceName: selectedRepair.deviceName,
        issueDescription: selectedRepair.issueDescription,
        status: selectedRepair.status,
        estimatedCost: Number(selectedRepair.estimatedCost ?? 0),
        depositAmount: Number(selectedRepair.paidAmount ?? 0),
        remainingAmount: Number(selectedRepair.remainingAmount ?? 0)
      }
    });
    if (!printResult.ok) setStatus({ tone: 'error', message: printResult.error || 'تعذر تنفيذ الطباعة' });
  };

  const addPayment = useMutation({ mutationFn: async () => {
    if (addPaymentIssue) throw new Error(addPaymentIssue);
    if (!actorUserId) throw new Error('الجلسة الحالية غير صالحة. أعد تسجيل الدخول.');
    const result = await window.daman.addRepairPayment({
      repairId: selectedRepair.id,
      amount: paymentAmountNumber,
      method: paymentMethod,
      cashboxId: paymentCashboxId,
      walletId: paymentMethod === 'wallet' ? paymentWalletId : undefined,
      terminalId: paymentMethod === 'card' ? paymentTerminalId : undefined,
      actorUserId
    });
    if (!result.ok) throw new Error(result.error);
    return result.data;
  }, onSuccess: () => {
    setPaymentAmount('0');
    setStatus({ tone: 'success', message: 'تم تسجيل دفعة الصيانة.' });
    void queryClient.invalidateQueries({ queryKey: ['repairs'] });
  }, onError: (mutationError) => setStatus({ tone: 'error', message: (mutationError as Error).message }) });

  return (
    <ModuleShell title="الصيانة" subtitle="إدارة أوامر الصيانة والتحصيلات وتغيير الحالة.">
      <StatGrid items={[
        { label: 'عدد أوامر الصيانة', value: repairs.length },
        { label: 'إجمالي المحصل', value: formatMoney(repairs.reduce((sum, row) => sum + Number(row.paidAmount ?? 0), 0)) },
        { label: 'المتبقي للتحصيل', value: formatMoney(repairs.reduce((sum, row) => sum + Number(row.remainingAmount ?? 0), 0)) },
        { label: 'جاهز للتسليم', value: repairs.filter((row) => row.status === 'ready').length }
      ]} />

      {isError && <div className="mb-4"><AlertPanel tone="error">{(error as Error).message}</AlertPanel></div>}

      <div className="mb-5 rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <h3 className="mb-3 text-lg font-bold">إنشاء أمر صيانة جديد</h3>
        <div className="grid gap-3 md:grid-cols-5">
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
            {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
          </select>
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="الجهاز" value={deviceName} onChange={(e) => setDeviceName(e.target.value)} />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="وصف العطل" value={issueDescription} onChange={(e) => setIssueDescription(e.target.value)} />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="التكلفة التقديرية" value={estimatedCost} onChange={(e) => setEstimatedCost(e.target.value)} />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="العربون" value={depositAmount} onChange={(e) => setDepositAmount(e.target.value)} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-slate-400">
          <span>العميل المختار: {selectedCustomer?.name ?? '—'}</span>
          <span>·</span>
          <span>التكلفة: {formatMoney(estimatedCostNumber || 0)}</span>
          <span>·</span>
          <span>العربون: {formatMoney(depositAmountNumber || 0)}</span>
        </div>
        <div className="mt-4 flex flex-wrap gap-3">
          <button onClick={() => createRepair.mutate()} disabled={Boolean(createRepairIssue) || createRepair.isPending} className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60">{createRepair.isPending ? 'جارٍ إنشاء الأمر...' : 'إنشاء أمر صيانة'}</button>
          {createRepairIssue && <div className="min-w-[260px] flex-1"><AlertPanel tone="warning">{createRepairIssue}</AlertPanel></div>}
        </div>
      </div>

      <div className="mb-5 rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <h3 className="mb-3 text-lg font-bold">تحديد أمر الصيانة الحالي</h3>
        <div className="grid gap-3 md:grid-cols-[1.3fr_0.8fr_0.8fr]">
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={selectedRepair?.id ?? ''} onChange={(e) => setRepairId(e.target.value)}>
            <option value="">اختر أمر صيانة</option>
            {repairs.map((repair) => <option key={repair.id} value={repair.id}>{repair.repairNo} · {repair.customerName} · {repair.deviceName}</option>)}
          </select>
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={newStatus} onChange={(e) => setNewStatus(e.target.value as RepairStatus)}>
            {REPAIR_STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          <button onClick={() => changeStatus.mutate()} disabled={Boolean(changeStatusIssue) || changeStatus.isPending} className="rounded-xl bg-sky-600 px-4 py-2 font-bold text-white hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-60">{changeStatus.isPending ? 'جارٍ تحديث الحالة...' : 'تحديث الحالة'}</button>
        </div>
        {selectedRepair ? (
          <div className="mt-3 rounded-xl border border-slate-800 bg-slate-900 p-3 text-sm text-slate-300">
            <div>الحالة الحالية: <span className="font-bold text-white">{getRepairStatusLabel(selectedRepair.status)}</span></div>
            <div className="mt-1 text-xs text-slate-400">{REPAIR_STATUS_OPTIONS.find((option) => option.value === newStatus)?.description ?? '—'}</div>
            <div className="mt-1">المحصل: {formatMoney(selectedRepair.paidAmount ?? 0)} · المتبقي: {formatMoney(selectedRepair.remainingAmount ?? 0)}</div>
            <button onClick={printSelectedRepair} className="mt-3 rounded-xl border border-slate-700 px-3 py-2 text-sm">طباعة إيصال الاستلام</button>
          </div>
        ) : changeStatusIssue ? <div className="mt-3"><AlertPanel tone="warning">{changeStatusIssue}</AlertPanel></div> : null}
      </div>

      <div className="mb-5 rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <h3 className="mb-3 text-lg font-bold">تحصيل دفعة</h3>
        <div className="grid gap-3 md:grid-cols-6">
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="مبلغ التحصيل" value={paymentAmount} onChange={(e) => setPaymentAmount(e.target.value)} />
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>
            <option value="cash">نقدي</option>
            <option value="card">بطاقة</option>
            <option value="wallet">محفظة</option>
          </select>
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={paymentCashboxId} onChange={(e) => setPaymentCashboxId(e.target.value)} disabled={paymentMethod === 'wallet'}>
            {cashboxes.map((cashbox) => <option key={cashbox.id} value={cashbox.id}>{cashbox.name}</option>)}
          </select>
          {paymentMethod === 'wallet' ? (
            <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={paymentWalletId} onChange={(e) => setPaymentWalletId(e.target.value)}>
              <option value="">اختر محفظة</option>
              {wallets.map((wallet) => <option key={wallet.id} value={wallet.id}>{wallet.name}</option>)}
            </select>
          ) : paymentMethod === 'card' ? (
            <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={paymentTerminalId} onChange={(e) => setPaymentTerminalId(e.target.value)}>
              <option value="">اختر ماكينة</option>
              {terminals.map((terminal) => <option key={terminal.id} value={terminal.id}>{terminal.name}</option>)}
            </select>
          ) : (
            <div className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-slate-300">
              {selectedRepair ? `المتبقي: ${formatMoney(selectedRepair.remainingAmount ?? 0)}` : 'اختر أمر صيانة أولًا'}
            </div>
          )}
          <button onClick={() => addPayment.mutate()} disabled={Boolean(addPaymentIssue) || addPayment.isPending} className="rounded-xl bg-amber-600 px-4 py-2 font-bold text-white hover:bg-amber-500 disabled:cursor-not-allowed disabled:opacity-60">{addPayment.isPending ? 'جارٍ تسجيل الدفعة...' : 'إضافة دفعة'}</button>
        </div>
        {addPaymentIssue && <div className="mt-3"><AlertPanel tone="warning">{addPaymentIssue}</AlertPanel></div>}
      </div>

      {status && <div className="mb-4"><AlertPanel tone={status.tone}>{status.message}</AlertPanel></div>}

      <div className="mb-5">
        <h3 className="mb-3 text-lg font-bold">أوامر الصيانة</h3>
        <TableShell
          headers={['رقم الأمر', 'العميل', 'الجهاز', 'الحالة', 'التقديري', 'المحصل', 'المتبقي', 'اختيار']}
          emptyText="لا توجد أوامر صيانة"
          rows={repairs.map((row) => [
            row.repairNo,
            row.customerName,
            row.deviceName,
            getRepairStatusLabel(row.status),
            formatMoney(row.estimatedCost),
            formatMoney(row.paidAmount),
            formatMoney(row.remainingAmount),
            <button key={row.id} onClick={() => setRepairId(row.id)} className="rounded-lg border border-slate-700 px-3 py-1 text-xs text-slate-200 hover:border-sky-500 hover:text-sky-200">تحميل</button>
          ])}
        />
      </div>
      <div className="mb-5 grid gap-4 xl:grid-cols-2">
        <div>
          <h3 className="mb-3 text-lg font-bold">سجل الحالة</h3>
          <TableShell headers={['الأمر', 'من', 'إلى', 'ملاحظة', 'التاريخ']} emptyText="لا يوجد سجل حالات" rows={history.map((row) => [row.repairId, getRepairStatusLabel(row.oldStatus), getRepairStatusLabel(row.newStatus), row.note ?? '—', row.changedAt])} />
        </div>
        <div>
          <h3 className="mb-3 text-lg font-bold">دفعات الصيانة</h3>
          <TableShell headers={['رقم الأمر', 'الطريقة', 'القناة', 'المبلغ', 'المستخدم', 'التاريخ']} emptyText="لا توجد دفعات" rows={payments.map((row) => [row.repairNo ?? row.repairId, row.method, row.walletName ?? row.cashboxName ?? row.terminalName ?? '—', formatMoney(row.amount), row.createdByName ?? '—', formatDateTime(row.createdAt)])} />
        </div>
      </div>
    </ModuleShell>
  );
}
