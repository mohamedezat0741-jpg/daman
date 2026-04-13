import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { AlertPanel, ModuleShell, StatGrid, TableShell, formatMoney } from '../common/ModuleShell';
import { useAuth } from '@ui/auth/AuthContext';
import type {
  CashboxOverview,
  WalletCommissionMode,
  WalletTransferDirection,
  WalletTransferSettlementFilters,
  WalletTransferSettlementPayload,
  WalletTransfersOverview
} from '@shared/types/ipc';

function ensureOk<T>(result: { ok: boolean; data?: T; error?: string }) {
  if (!result.ok) throw new Error(result.error);
  return result.data as T;
}

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}


type SettlementBucket = {
  name: string;
  operationCount: number;
  totalAmount: number;
  totalCommission: number;
  netIn: number;
  netOut: number;
};

function buildSettlementBuckets(operations: WalletTransferSettlementPayload['effectiveOperations'], dimension: 'wallet' | 'cashbox'): SettlementBucket[] {
  const buckets = new Map<string, SettlementBucket>();
  for (const row of operations ?? []) {
    const name = dimension === 'wallet' ? String(row.walletName ?? 'غير معروف') : String(row.cashboxName ?? 'غير معروفة');
    const current = buckets.get(name) ?? { name, operationCount: 0, totalAmount: 0, totalCommission: 0, netIn: 0, netOut: 0 };
    current.operationCount += 1;
    current.totalAmount += Number(row.amount ?? 0);
    current.totalCommission += Number(row.commissionAmount ?? 0);
    if (dimension === 'wallet') {
      if (row.direction === 'cash_in') current.netIn += Number(row.netAmount ?? 0);
      else current.netOut += Number(row.netAmount ?? 0);
    } else {
      if (row.direction === 'cash_out') current.netIn += Number(row.amount ?? 0);
      else current.netOut += Number(row.amount ?? 0);
    }
    buckets.set(name, current);
  }
  return Array.from(buckets.values()).sort((a, b) => (b.totalAmount - a.totalAmount) || a.name.localeCompare(b.name, 'ar'));
}

export function WalletTransfersPage() {
  const qc = useQueryClient();
  const { session, hasPermission } = useAuth();
  const actorUserId = session?.user.id ?? '';
  const canViewWalletTransfers = hasPermission('Wallet Transfers', 'view');
  const canCreateWalletTransfer = hasPermission('Wallet Transfers', 'create');
  const canEditWalletTransfer = hasPermission('Wallet Transfers', 'edit');
  const canArchiveWalletTransfer = hasPermission('Wallet Transfers', 'archive');
  const canDeleteWalletTransfer = hasPermission('Wallet Transfers', 'delete');
  const canReverseWalletTransfer = hasPermission('Wallet Transfers', 'reverse');
  const canUnlockWalletTransfer = hasPermission('Wallet Transfers', 'unlock_wallet');
  const canExportWalletTransfer = hasPermission('Wallet Transfers', 'export');
  const [walletId, setWalletId] = useState('');
  const [cashboxId, setCashboxId] = useState('');
  const [direction, setDirection] = useState<WalletTransferDirection>('cash_in');
  const [amount, setAmount] = useState('');
  const [commissionAmount, setCommissionAmount] = useState('0');
  const [commissionMode, setCommissionMode] = useState<WalletCommissionMode>('deducted');
  const [referenceCode, setReferenceCode] = useState('');
  const [note, setNote] = useState('');
  const [status, setStatus] = useState<string>('');
  const [exportMessage, setExportMessage] = useState('');
  const [settlementFilters, setSettlementFilters] = useState<WalletTransferSettlementFilters>({ from: todayIsoDate(), to: todayIsoDate(), status: 'all' });
  const [newWalletCode, setNewWalletCode] = useState('');
  const [newWalletName, setNewWalletName] = useState('');
  const [newWalletProvider, setNewWalletProvider] = useState('');
  const [newWalletPhone, setNewWalletPhone] = useState('');
  const [newWalletMaxTransferLimit, setNewWalletMaxTransferLimit] = useState('0');
  const [editingWalletId, setEditingWalletId] = useState('');
  const [editWalletCode, setEditWalletCode] = useState('');
  const [editWalletName, setEditWalletName] = useState('');
  const [editWalletProvider, setEditWalletProvider] = useState('');
  const [editWalletPhone, setEditWalletPhone] = useState('');
  const [editWalletMaxTransferLimit, setEditWalletMaxTransferLimit] = useState('');

  const overview = useQuery({
    queryKey: ['wallet-transfers-overview'],
    queryFn: async () => ensureOk<WalletTransfersOverview>(await window.daman.getWalletTransfersOverview()),
    enabled: canViewWalletTransfers
  });
  const settlement = useQuery({
    queryKey: ['wallet-transfers-settlement', settlementFilters],
    queryFn: async () => ensureOk<WalletTransferSettlementPayload>(await window.daman.getWalletTransferSettlement(settlementFilters)),
    enabled: canViewWalletTransfers
  });
  const cashboxOverview = useQuery({
    queryKey: ['cashbox-overview'],
    queryFn: async () => ensureOk<CashboxOverview>(await window.daman.getCashboxOverview()),
    enabled: canViewWalletTransfers
  });

  const wallets = overview.data?.wallets ?? [];
  const operations = overview.data?.operations ?? [];
  const summary = overview.data?.summary;
  const cashboxes = cashboxOverview.data?.cashboxes ?? [];
  const settlementData = settlement.data;
  const effectiveOperations = settlementData?.effectiveOperations ?? [];
  const settlementWalletBuckets = useMemo(() => buildSettlementBuckets(effectiveOperations, 'wallet'), [effectiveOperations]);
  const settlementCashboxBuckets = useMemo(() => buildSettlementBuckets(effectiveOperations, 'cashbox'), [effectiveOperations]);
  const activeWallets = wallets.filter((row) => Number(row.isActive ?? 1) === 1);
  const editingWallet = wallets.find((row) => row.id === editingWalletId);
  const selectedWallet = wallets.find((row) => row.id === walletId);
  const selectedCashbox = cashboxes.find((row) => row.id === cashboxId);
  const numericAmount = Number(amount || 0);
  const numericCommission = Math.max(0, Number(commissionAmount || 0));
  const remainingLimit = useMemo(() => {
    const limit = Number(selectedWallet?.maxTransferLimit ?? 0);
    if (!limit) return null;
    return Number(selectedWallet?.remainingLimit ?? Math.max(0, limit - Number(selectedWallet?.transferLimitUsed ?? 0)));
  }, [selectedWallet]);
  const walletDelta = direction === 'cash_in'
    ? Math.max(0, commissionMode === 'deducted' ? numericAmount - numericCommission : numericAmount)
    : -(commissionMode === 'added' ? numericAmount + numericCommission : numericAmount);
  const cashboxDelta = direction === 'cash_in' ? -numericAmount : numericAmount;

  const formError = useMemo(() => {
    if (!actorUserId) return 'الجلسة الحالية غير صالحة';
    if (!walletId) return 'اختر المحفظة';
    if (!cashboxId) return 'اختر الخزنة أو الدرج';
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) return 'المبلغ الأساسي يجب أن يكون أكبر من صفر';
    if (!Number.isFinite(numericCommission) || numericCommission < 0) return 'العمولة غير صالحة';
    if (direction === 'cash_in' && numericCommission > numericAmount) return 'العمولة لا يمكن أن تتجاوز قيمة الإيداع';
    if (selectedWallet && Number(selectedWallet.transferLimitIsLocked ?? 0) === 1) return 'المحفظة مقفلة ولا يمكن استخدامها الآن';
    if (direction === 'cash_in' && selectedCashbox && Number(selectedCashbox.balance ?? 0) - numericAmount < -0.001) {
      return `رصيد الخزنة لا يكفي. المتاح: ${formatMoney(Number(selectedCashbox.balance ?? 0))}`;
    }
    if (direction === 'cash_out' && selectedWallet && Number(selectedWallet.balance ?? 0) + walletDelta < -0.001) {
      return `رصيد المحفظة لا يكفي. المتاح: ${formatMoney(Number(selectedWallet.balance ?? 0))}`;
    }
    if (remainingLimit !== null && numericAmount > 0 && numericAmount - remainingLimit > 0.001) {
      return `العملية ستتجاوز الحد المتبقي للمحفظة (${formatMoney(remainingLimit)})`;
    }
    return '';
  }, [actorUserId, cashboxId, direction, numericAmount, numericCommission, remainingLimit, selectedCashbox, selectedWallet, walletDelta, walletId]);

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ['wallet-transfers-overview'] });
    await qc.invalidateQueries({ queryKey: ['wallet-transfers-settlement'] });
    await qc.invalidateQueries({ queryKey: ['cashbox-overview'] });
  };

  const startEditWallet = (row: typeof wallets[number]) => {
    setEditingWalletId(row.id);
    setEditWalletCode(row.code || '');
    setEditWalletName(row.name || '');
    setEditWalletProvider(row.provider || '');
    setEditWalletPhone(row.phone || '');
    setEditWalletMaxTransferLimit(String(Number(row.maxTransferLimit ?? 0)));
  };

  const createOp = useMutation({
    mutationFn: async () => ensureOk(await window.daman.createWalletTransferOperation({ walletId, cashboxId, direction, amount: numericAmount, commissionAmount: numericCommission, commissionMode, referenceCode, note, actorUserId })),
    onSuccess: async (result: { id: string; createdAt: string; netAmount: number }) => {
      const printResult = await window.daman.printDocument({
        kind: 'wallet-transfer',
        title: 'إيصال تحويل محفظة',
        payload: {
          walletName: selectedWallet?.name || walletId,
          cashboxName: selectedCashbox?.name || cashboxId,
          direction,
          amount: numericAmount,
          commissionAmount: numericCommission,
          netAmount: Number(result.netAmount || 0),
          note: [referenceCode ? `مرجع: ${referenceCode}` : null, note || null].filter(Boolean).join(' • '),
          createdAt: result.createdAt
        }
      });
      setStatus(printResult.ok ? 'تم تسجيل العملية وطباعة الإيصال' : `تم تسجيل العملية لكن الطباعة فشلت: ${printResult.error}`);
      setAmount('');
      setCommissionAmount('0');
      setReferenceCode('');
      setNote('');
      await refresh();
    },
    onError: (e) => setStatus((e as Error).message)
  });
  const reverseOp = useMutation({
    mutationFn: async (operationId: string) => ensureOk(await window.daman.reverseWalletTransferOperation({ operationId, actorUserId })),
    onSuccess: async () => {
      setStatus('تم عكس العملية');
      await refresh();
    },
    onError: (e) => setStatus((e as Error).message)
  });
  const unlockWallet = useMutation({
    mutationFn: async (input: { walletId: string; resetUsedAmount: boolean }) => ensureOk(await window.daman.unlockWalletTransferWallet({ ...input, actorUserId })),
    onSuccess: async () => {
      setStatus('تمت إعادة فتح المحفظة');
      await refresh();
    },
    onError: (e) => setStatus((e as Error).message)
  });
  const createWallet = useMutation({
    mutationFn: async () => ensureOk(await window.daman.createWalletTransferWallet({ code: newWalletCode, name: newWalletName, provider: newWalletProvider, phone: newWalletPhone || null, maxTransferLimit: Number(newWalletMaxTransferLimit || 0), actorUserId })),
    onSuccess: async () => {
      setStatus('تم إنشاء المحفظة الجديدة');
      setNewWalletCode('');
      setNewWalletName('');
      setNewWalletProvider('');
      setNewWalletPhone('');
      setNewWalletMaxTransferLimit('0');
      await refresh();
    },
    onError: (e) => setStatus((e as Error).message)
  });
  const updateWallet = useMutation({
    mutationFn: async () => ensureOk(await window.daman.updateWalletTransferWallet({ walletId: editingWalletId, code: editWalletCode, name: editWalletName, provider: editWalletProvider, phone: editWalletPhone || null, maxTransferLimit: Number(editWalletMaxTransferLimit || 0), actorUserId })),
    onSuccess: async () => {
      setStatus('تم تحديث بيانات المحفظة');
      setEditingWalletId('');
      await refresh();
    },
    onError: (e) => setStatus((e as Error).message)
  });
  const setWalletActive = useMutation({
    mutationFn: async (input: { walletId: string; isActive: boolean }) => ensureOk(await window.daman.setWalletTransferWalletActive({ ...input, actorUserId })),
    onSuccess: async (_result, vars) => {
      setStatus(vars.isActive ? 'تمت إعادة تفعيل المحفظة' : 'تمت أرشفة المحفظة');
      await refresh();
    },
    onError: (e) => setStatus((e as Error).message)
  });
  const deleteWallet = useMutation({
    mutationFn: async (walletIdToDelete: string) => ensureOk(await window.daman.deleteWalletTransferWallet({ walletId: walletIdToDelete, actorUserId })),
    onSuccess: async () => {
      setStatus('تم حذف المحفظة');
      setEditingWalletId('');
      await refresh();
    },
    onError: (e) => setStatus((e as Error).message)
  });

  if (!canViewWalletTransfers) {
    return <ModuleShell title="المحافظ الإلكترونية" subtitle="قسم مستقل لإدارة السحب والإيداع النقدي للمحافظ بدون أي خلط مع سداد الفواتير، مع تسوية يومية مستقلة وسجل مراجعة للحركات.">
      <AlertPanel tone="warning">ليس لديك صلاحية الاطلاع على هذا القسم. الصلاحية المطلوبة: Wallet Transfers.view</AlertPanel>
    </ModuleShell>;
  }

  return <ModuleShell title="المحافظ الإلكترونية" subtitle="قسم مستقل لإدارة السحب والإيداع النقدي للمحافظ بدون أي خلط مع سداد الفواتير، مع تسوية يومية مستقلة وسجل مراجعة للحركات.">
    <StatGrid items={[
      { label: 'عدد المحافظ', value: wallets.length },
      { label: 'العمليات النشطة', value: summary?.postedCount ?? operations.filter((row) => row.status === 'posted').length },
      { label: 'محافظ مقفلة', value: summary?.lockedWalletCount ?? wallets.filter((row) => Number(row.transferLimitIsLocked ?? 0) === 1).length },
      { label: 'إجمالي العمولات', value: formatMoney(summary?.totalCommission ?? operations.reduce((sum, row) => sum + Number(row.commissionAmount ?? 0), 0)) }
    ]} />
    {status ? <div className="mb-4"><AlertPanel tone={status.includes('تم') ? 'success' : 'warning'}>{status}</AlertPanel></div> : null}
    <div className="mb-5 grid gap-5 xl:grid-cols-[0.95fr_1.05fr]">
      <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-3">
        <div>
          <h3 className="text-lg font-bold">Phase 1 · نواة عمليات المحافظ</h3>
          <p className="mt-1 text-sm text-slate-400">تنفيذ معزول للسحب والإيداع النقدي، مع فحص الرصيد والحد الأقصى قبل الحفظ.</p>
        </div>
        <select className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={walletId} onChange={(e) => setWalletId(e.target.value)}>
          <option value="">اختر المحفظة</option>
          {activeWallets.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
        <select className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={cashboxId} onChange={(e) => setCashboxId(e.target.value)}>
          <option value="">اختر الدرج / الخزنة</option>
          {cashboxes.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
        <select className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={direction} onChange={(e) => setDirection(e.target.value as WalletTransferDirection)}>
          <option value="cash_in">إيداع إلى المحفظة مقابل نقدي</option>
          <option value="cash_out">سحب من المحفظة مقابل نقدي</option>
        </select>
        <div className="grid gap-3 md:grid-cols-2">
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" placeholder="المبلغ الأساسي" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" placeholder="العمولة" value={commissionAmount} onChange={(e) => setCommissionAmount(e.target.value)} />
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={commissionMode} onChange={(e) => setCommissionMode(e.target.value as WalletCommissionMode)}>
            <option value="deducted">العمولة مخصومة</option>
            <option value="added">العمولة مضافة</option>
          </select>
          <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="رقم المرجع / العملية" value={referenceCode} onChange={(e) => setReferenceCode(e.target.value)} />
        </div>
        <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" placeholder="ملاحظة" value={note} onChange={(e) => setNote(e.target.value)} />
        {selectedWallet ? <AlertPanel tone={Number(selectedWallet.transferLimitIsLocked ?? 0) === 1 ? 'error' : 'neutral'}>
          الرصيد الحالي: {formatMoney(Number(selectedWallet.balance ?? 0))} — الحد: {formatMoney(Number(selectedWallet.maxTransferLimit ?? 0))} — المستخدم: {formatMoney(Number(selectedWallet.transferLimitUsed ?? 0))} — المتبقي: {remainingLimit === null ? 'غير محدد' : formatMoney(remainingLimit)}{selectedWallet.phone ? ` — رقم المحفظة: ${selectedWallet.phone}` : ''}
        </AlertPanel> : null}
        {selectedCashbox ? <AlertPanel tone="neutral">رصيد الخزنة المختارة: {formatMoney(Number(selectedCashbox.balance ?? 0))}</AlertPanel> : null}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3 text-sm text-slate-300">
          <div className="mb-2 font-bold text-slate-200">معاينة الأثر قبل الحفظ</div>
          <div className="grid gap-2 md:grid-cols-2">
            <div>أثر المحفظة: <span className={walletDelta >= 0 ? 'text-emerald-300' : 'text-rose-300'}>{walletDelta >= 0 ? '+' : ''}{formatMoney(walletDelta)}</span></div>
            <div>أثر الخزنة: <span className={cashboxDelta >= 0 ? 'text-emerald-300' : 'text-rose-300'}>{cashboxDelta >= 0 ? '+' : ''}{formatMoney(cashboxDelta)}</span></div>
          </div>
        </div>
        {!canCreateWalletTransfer ? <AlertPanel tone="warning">ليس لديك صلاحية تنفيذ عمليات المحافظ.</AlertPanel> : formError ? <AlertPanel tone="warning">{formError}</AlertPanel> : <AlertPanel tone="success">العملية جاهزة للحفظ ولن تلمس أي قسم بيع أو سداد فواتير.</AlertPanel>}
        <button disabled={createOp.isPending || !canCreateWalletTransfer || Boolean(formError)} onClick={() => createOp.mutate()} className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white disabled:opacity-50">تأكيد العملية</button>
      </div>
      <div className="rounded-2xl border border-slate-800 bg-slate-950 p-4">
        <h3 className="mb-3 text-lg font-bold">المحافظ والقيود</h3>
        <div className="mb-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
          <div>
            <h4 className="text-base font-bold">إنشاء محفظة إلكترونية جديدة</h4>
            <p className="text-sm text-slate-400">الذي كان ناقصًا فعلًا هو الإنشاء. القسم كان فيه تشغيل وتقارير وتعديل وأرشفة وحذف آمن، لكنه بلا create حقيقي، وده نقص واضح.</p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={newWalletCode} onChange={(e) => setNewWalletCode(e.target.value)} placeholder="كود المحفظة" />
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={newWalletName} onChange={(e) => setNewWalletName(e.target.value)} placeholder="اسم المحفظة" />
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={newWalletProvider} onChange={(e) => setNewWalletProvider(e.target.value)} placeholder="اسم المزود" />
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={newWalletPhone} onChange={(e) => setNewWalletPhone(e.target.value)} placeholder="رقم المحفظة" />
          </div>
          <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" value={newWalletMaxTransferLimit} onChange={(e) => setNewWalletMaxTransferLimit(e.target.value)} placeholder="الحد الأقصى اليومي/التشغيلي" />
          {!canCreateWalletTransfer ? <AlertPanel tone="warning">ليس لديك صلاحية إنشاء محافظ جديدة.</AlertPanel> : null}
          <button className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white disabled:opacity-50" disabled={createWallet.isPending || !canCreateWalletTransfer || !newWalletCode || !newWalletName || !newWalletProvider} onClick={() => createWallet.mutate()}>إنشاء المحفظة</button>
        </div>
        <TableShell headers={['المحفظة','المزود','الرصيد','الحد','المتبقي','الحالة','إدارة']} emptyText="لا توجد محافظ" rows={wallets.map((row) => {
          const stateLabel = Number(row.isActive ?? 1) !== 1 ? 'مؤرشفة' : Number(row.transferLimitIsLocked ?? 0) === 1 ? 'مقفلة' : 'نشطة';
          return [
            row.name,
            row.provider || '—',
            formatMoney(Number(row.balance ?? 0)),
            formatMoney(Number(row.maxTransferLimit ?? 0)),
            row.remainingLimit === null ? 'غير محدد' : formatMoney(Number(row.remainingLimit ?? 0)),
            stateLabel,
            <div className="flex flex-wrap gap-2">
              {Number(row.transferLimitIsLocked ?? 0) === 1 && canUnlockWalletTransfer ? <button onClick={() => unlockWallet.mutate({ walletId: row.id, resetUsedAmount: true })} className="rounded-xl border border-emerald-700 px-3 py-1 text-xs text-emerald-200">إعادة فتح</button> : null}
              {canEditWalletTransfer ? <button onClick={() => startEditWallet(row)} className="rounded-xl border border-slate-700 px-3 py-1 text-xs">تعديل</button> : null}
              {canArchiveWalletTransfer ? <button onClick={() => {
                const next = Number(row.isActive ?? 1) !== 1;
                if (window.confirm(next ? 'إعادة تفعيل المحفظة؟' : 'أرشفة المحفظة؟ سيتم الرفض إذا كان الرصيد غير صفر.')) setWalletActive.mutate({ walletId: row.id, isActive: next });
              }} className="rounded-xl border border-amber-700 px-3 py-1 text-xs text-amber-200">{Number(row.isActive ?? 1) === 1 ? 'أرشفة' : 'تفعيل'}</button> : null}
              {canDeleteWalletTransfer ? <button onClick={() => {
                if (window.confirm('حذف المحفظة نهائيًا؟ سيُرفض الحذف إذا كان عليها أي تاريخ أو رصيد.')) deleteWallet.mutate(row.id);
              }} className="rounded-xl border border-rose-700 px-3 py-1 text-xs text-rose-200">حذف</button> : null}
            </div>
          ];
        })} />
        {editingWallet ? <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h4 className="text-base font-bold">تعديل بيانات المحفظة</h4>
              <p className="text-sm text-slate-400">التعديل هنا آمن ويغيّر الحقول التعريفية فقط. الأرشفة تتطلب رصيدًا صفرًا، والحذف يتطلب صفر رصيد وصفر تاريخ.</p>
            </div>
            <button className="rounded-xl border border-slate-700 px-3 py-2 text-sm" onClick={() => setEditingWalletId('')}>إغلاق</button>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={editWalletCode} onChange={(e) => setEditWalletCode(e.target.value)} placeholder="كود المحفظة" />
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={editWalletName} onChange={(e) => setEditWalletName(e.target.value)} placeholder="اسم المحفظة" />
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={editWalletProvider} onChange={(e) => setEditWalletProvider(e.target.value)} placeholder="اسم المزود" />
            <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={editWalletPhone} onChange={(e) => setEditWalletPhone(e.target.value)} placeholder="رقم المحفظة" />
          </div>
          <input className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="number" value={editWalletMaxTransferLimit} onChange={(e) => setEditWalletMaxTransferLimit(e.target.value)} placeholder="الحد الأقصى" />
          <AlertPanel tone="neutral">الرصيد الحالي: {formatMoney(Number(editingWallet.balance ?? 0))} — المستخدم من الحد: {formatMoney(Number(editingWallet.transferLimitUsed ?? 0))} — المتبقي: {editingWallet.remainingLimit === null ? 'غير محدد' : formatMoney(Number(editingWallet.remainingLimit ?? 0))}</AlertPanel>
          {!canEditWalletTransfer ? <AlertPanel tone="warning">ليس لديك صلاحية تعديل بيانات المحافظ.</AlertPanel> : null}
          <button className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white disabled:opacity-50" disabled={updateWallet.isPending || !canEditWalletTransfer || !editWalletCode || !editWalletName || !editWalletProvider} onClick={() => updateWallet.mutate()}>حفظ التعديلات</button>
        </div> : null}
      </div>
    </div>

    <div className="mb-5 rounded-2xl border border-slate-800 bg-slate-950 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold">التسوية اليومية وتقارير المحافظ</h3>
          <p className="text-sm text-slate-400">فلترة مستقلة حسب الفترة والمحفظة والخزنة، مع ملخص صافي الحركة على الكاش والمحفظة.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="rounded-xl border border-slate-700 px-3 py-2 text-sm disabled:opacity-50" onClick={() => settlement.refetch()} disabled={settlement.isFetching || !canViewWalletTransfers}>تحديث التسوية</button>
          <button className="rounded-xl border border-emerald-700 px-3 py-2 text-sm text-emerald-200 disabled:opacity-50" disabled={!canExportWalletTransfer} onClick={async () => {
            const result = await window.daman.exportWalletTransferSettlementCsv(settlementFilters);
            setExportMessage(result.ok ? 'تم تصدير CSV لتسوية المحافظ' : (result.error || 'فشل تصدير CSV'));
          }}>تصدير CSV</button>
          <button className="rounded-xl border border-sky-700 px-3 py-2 text-sm text-sky-200 disabled:opacity-50" disabled={!canExportWalletTransfer} onClick={async () => {
            const result = await window.daman.exportWalletTransferSettlementPdf(settlementFilters);
            setExportMessage(result.ok ? 'تم تصدير PDF لتسوية المحافظ' : (result.error || 'فشل تصدير PDF'));
          }}>تصدير PDF</button>
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-5">
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="date" value={settlementFilters.from ?? ''} onChange={(e) => setSettlementFilters((prev) => ({ ...prev, from: e.target.value }))} />
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" type="date" value={settlementFilters.to ?? ''} onChange={(e) => setSettlementFilters((prev) => ({ ...prev, to: e.target.value }))} />
        <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={settlementFilters.walletId ?? ''} onChange={(e) => setSettlementFilters((prev) => ({ ...prev, walletId: e.target.value || undefined }))}>
          <option value="">كل المحافظ</option>
          {wallets.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
        <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={settlementFilters.cashboxId ?? ''} onChange={(e) => setSettlementFilters((prev) => ({ ...prev, cashboxId: e.target.value || undefined }))}>
          <option value="">كل الخزن</option>
          {cashboxes.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
        <select className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={settlementFilters.status ?? 'all'} onChange={(e) => setSettlementFilters((prev) => ({ ...prev, status: e.target.value as WalletTransferSettlementFilters['status'] }))}>
          <option value="all">كل الحالات</option>
          <option value="posted">مؤكدة</option>
          <option value="reversed">معكوسة</option>
        </select>
      </div>
      {exportMessage ? <div className="mb-3"><AlertPanel tone={exportMessage.includes('تم') ? 'success' : 'warning'}>{exportMessage}</AlertPanel></div> : null}
      <StatGrid items={[
        { label: 'عدد السجلات المطابقة', value: settlementData?.summary.operationCount ?? 0 },
        { label: 'الحركة المالية الفعلية', value: formatMoney(settlementData?.summary.effectiveTotalAmount ?? 0) },
        { label: 'العمولات الفعلية', value: formatMoney(settlementData?.summary.effectiveTotalCommission ?? 0) },
        { label: 'صافي الكاش داخل الخزن', value: formatMoney((settlementData?.summary.effectiveNetCashboxIn ?? 0) - (settlementData?.summary.effectiveNetCashboxOut ?? 0)) }
      ]} />
      <div className="grid gap-3 md:grid-cols-3">
        <AlertPanel tone="neutral">العمليات الفعالة داخل التسوية: {settlementData?.summary.effectiveOperationCount ?? 0}</AlertPanel>
        <AlertPanel tone="neutral">الأصول التي تم عكسها: {settlementData?.summary.reversedSourceCount ?? 0}</AlertPanel>
        <AlertPanel tone="neutral">قيود العكس نفسها: {settlementData?.summary.reversalOperationCount ?? 0}</AlertPanel>
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <div>
          <h4 className="mb-3 text-base font-bold">تسوية المحافظ</h4>
          <TableShell headers={['المحفظة','عدد العمليات الفعالة','إجمالي الحركة','العمولات','داخل المحفظة','خارج المحفظة']} emptyText="لا توجد حركة فعالة ضمن الفلاتر المحددة" rows={settlementWalletBuckets.map((row) => [row.name, row.operationCount, formatMoney(row.totalAmount), formatMoney(row.totalCommission), formatMoney(row.netIn), formatMoney(row.netOut)])} />
        </div>
        <div>
          <h4 className="mb-3 text-base font-bold">تسوية الخزن المرتبطة</h4>
          <TableShell headers={['الخزنة','عدد العمليات الفعالة','إجمالي الحركة','العمولات','داخل الخزنة','خارج الخزنة']} emptyText="لا توجد حركة فعالة ضمن الفلاتر المحددة" rows={settlementCashboxBuckets.map((row) => [row.name, row.operationCount, formatMoney(row.totalAmount), formatMoney(row.totalCommission), formatMoney(row.netIn), formatMoney(row.netOut)])} />
        </div>
      </div>
    </div>

    <div className="mb-5">
      <h3 className="mb-3 text-lg font-bold">سجل الفترة بعد تطبيق الفلاتر</h3>
      <TableShell headers={['الوقت','المحفظة','الدرج','الاتجاه','القيمة','العمولة','الوضع','الصافي','المرجع','الحالة']} emptyText="لا توجد عمليات ضمن الفلاتر المحددة" rows={(settlementData?.operations ?? []).map((row) => [new Date(row.createdAt).toLocaleString('ar-EG'), row.walletName, row.cashboxName, row.direction === 'cash_in' ? 'إيداع للمحفظة' : 'سحب من المحفظة', formatMoney(Number(row.amount || 0)), formatMoney(Number(row.commissionAmount || 0)), row.commissionMode === 'added' ? 'مضافة' : 'مخصومة', formatMoney(Number(row.netAmount || 0)), row.referenceCode || '—', row.status])} />
    </div>

    <TableShell headers={['الوقت','المحفظة','الدرج','الاتجاه','القيمة','العمولة','الوضع','الصافي','المرجع','الحالة','إجراء']} emptyText="لا توجد عمليات" rows={operations.map((row) => [new Date(row.createdAt).toLocaleString('ar-EG'), row.walletName, row.cashboxName, row.direction === 'cash_in' ? 'إيداع للمحفظة' : 'سحب من المحفظة', formatMoney(Number(row.amount || 0)), formatMoney(Number(row.commissionAmount || 0)), row.commissionMode === 'added' ? 'مضافة' : 'مخصومة', formatMoney(Number(row.netAmount || 0)), row.referenceCode || '—', row.status, row.status === 'posted' && canReverseWalletTransfer ? <button onClick={() => reverseOp.mutate(row.id)} className="rounded-xl border border-amber-700 px-3 py-1 text-xs text-amber-200">عكس</button> : row.status === 'posted' ? 'بدون صلاحية عكس' : '—'])} />
  </ModuleShell>;
}
