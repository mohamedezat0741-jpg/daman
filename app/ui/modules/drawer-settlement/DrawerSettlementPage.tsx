import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import type { DrawerBalanceBreakdown, DrawerOverview, DrawerReconciliationRow, DrawerSessionRow } from '../../../shared/types/ipc';
import { AlertPanel, ModuleShell, StatGrid, TableShell, formatMoney, formatDateTime } from '../common/ModuleShell'

type StatusTone = 'neutral' | 'success' | 'warning' | 'error';

function ensureOk<T>(result: { ok: boolean; data?: T; error?: string }) {
  if (!result.ok) throw new Error(result.error || 'حدث خطأ غير متوقع');
  return result.data as T;
}

function formatStatus(status: DrawerReconciliationRow['status']) {
  if (status === 'balanced') return 'مطابق';
  if (status === 'shortage') return 'عجز';
  return 'زيادة';
}

function BreakdownCard({ breakdown, actualAmount }: { breakdown: DrawerBalanceBreakdown; actualAmount: number }) {
  const differenceAmount = Number(actualAmount || 0) - Number(breakdown.expectedAmount || 0);
  return (
    <div className="mb-5 rounded-2xl border border-slate-800 bg-slate-950 p-4 text-sm text-slate-300">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-white">معاينة التسوية الحالية</h3>
          <p className="text-xs text-slate-500">المتوقع محسوب من الدفتر المالي المركزي للحركات النقدية على الخزنة أثناء الجلسة المفتوحة.</p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-right">
          <div className="text-xs text-slate-500">الرصيد المتوقع</div>
          <div className="text-lg font-bold text-emerald-300">{formatMoney(breakdown.expectedAmount)}</div>
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-3"><div className="text-xs text-slate-500">افتتاحي</div><div className="mt-1 font-bold text-white">{formatMoney(breakdown.openingAmount)}</div></div>
        <div className="rounded-xl border border-emerald-900/70 bg-emerald-950/30 p-3"><div className="text-xs text-emerald-300">إجمالي الداخل</div><div className="mt-1 font-bold text-emerald-200">{formatMoney(breakdown.inflows)}</div></div>
        <div className="rounded-xl border border-rose-900/70 bg-rose-950/30 p-3"><div className="text-xs text-rose-300">إجمالي الخارج</div><div className="mt-1 font-bold text-rose-200">{formatMoney(breakdown.outflows)}</div></div>
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-3"><div className="text-xs text-slate-500">الفرق الحالي على العد</div><div className={`mt-1 font-bold ${differenceAmount === 0 ? 'text-emerald-300' : differenceAmount > 0 ? 'text-amber-300' : 'text-rose-300'}`}>{formatMoney(differenceAmount)}</div></div>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-3"><div className="text-xs text-slate-500">مبيعات نقدية</div><div className="mt-1 font-semibold text-white">{formatMoney(breakdown.cashSalesIn)}</div></div>
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-3"><div className="text-xs text-slate-500">تحصيلات صيانة</div><div className="mt-1 font-semibold text-white">{formatMoney(breakdown.repairCollectionsIn)}</div></div>
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-3"><div className="text-xs text-slate-500">سداد عملاء</div><div className="mt-1 font-semibold text-white">{formatMoney(breakdown.customerPaymentsIn)}</div></div>
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-3"><div className="text-xs text-slate-500">مرتجعات موردين</div><div className="mt-1 font-semibold text-white">{formatMoney(breakdown.supplierReturnsIn)}</div></div>
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-3"><div className="text-xs text-slate-500">تحويلات داخلة</div><div className="mt-1 font-semibold text-white">{formatMoney(breakdown.transfersIn)}</div></div>
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-3"><div className="text-xs text-slate-500">مدفوعات شراء</div><div className="mt-1 font-semibold text-white">{formatMoney(breakdown.purchasePaymentsOut)}</div></div>
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-3"><div className="text-xs text-slate-500">مرتجعات بيع</div><div className="mt-1 font-semibold text-white">{formatMoney(breakdown.returnRefundsOut)}</div></div>
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-3"><div className="text-xs text-slate-500">مصروفات</div><div className="mt-1 font-semibold text-white">{formatMoney(breakdown.expensesOut)}</div></div>
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-3"><div className="text-xs text-slate-500">تحويلات خارجة</div><div className="mt-1 font-semibold text-white">{formatMoney(breakdown.transfersOut)}</div></div>
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-3"><div className="text-xs text-slate-500">أخرى</div><div className="mt-1 font-semibold text-white">{formatMoney(breakdown.otherIn - breakdown.otherOut)}</div></div>
      </div>
    </div>
  );
}

export function DrawerSettlementPage() {
  const queryClient = useQueryClient();
  const { session } = useAuth();
  const actorUserId = session?.user.id ?? '';
  const [openingAmount, setOpeningAmount] = useState('500');
  const [closingAmount, setClosingAmount] = useState('');
  const [reason, setReason] = useState('');
  const [status, setStatus] = useState<{ tone: StatusTone; message: string } | null>(null);

  const { data, isError, error } = useQuery<DrawerOverview>({ queryKey: ['drawer-overview'], queryFn: async () => ensureOk<DrawerOverview>(await window.daman.getDrawerOverview()) });

  const openSession = useMemo(() => (data?.sessions ?? []).find((row) => row.status === 'open'), [data?.sessions]);
  const openingAmountNumber = Number(openingAmount || 0);
  const closingAmountNumber = Number(closingAmount || 0);
  const liveExpected = Number(data?.activeSessionBreakdown?.expectedAmount ?? openSession?.expectedAmount ?? openSession?.openingAmount ?? 0);
  const liveDifference = closingAmount === '' ? 0 : closingAmountNumber - liveExpected;

  const openDrawerIssue = useMemo(() => {
    if (openSession) return `يوجد درج مفتوح بالفعل لخزنة ${openSession.cashboxName}. أغلقه أولًا.`;
    if (openingAmountNumber < 0) return 'الرصيد الافتتاحي لا يمكن أن يكون سالبًا';
    return null;
  }, [openSession, openingAmountNumber]);

  const closeDrawerIssue = useMemo(() => {
    if (!openSession) return 'لا توجد جلسة درج مفتوحة';
    if (closingAmount === '') return 'أدخل الرصيد الفعلي عند الإغلاق';
    if (closingAmountNumber < 0) return 'الرصيد عند الإغلاق لا يمكن أن يكون سالبًا';
    if (Math.abs(liveDifference) > 0.009 && !reason.trim()) return 'سبب الفرق مطلوب قبل الإغلاق';
    return null;
  }, [closingAmount, closingAmountNumber, liveDifference, openSession, reason]);

  const openDrawer = useMutation({
    mutationFn: async () => {
      if (openDrawerIssue) throw new Error(openDrawerIssue);
      return ensureOk(await window.daman.openDrawer({ cashboxId: 'cashbox-main', openingAmount: openingAmountNumber, userId: actorUserId }));
    },
    onSuccess: () => {
      setStatus({ tone: 'success', message: 'تم فتح جلسة درج جديدة.' });
      void queryClient.invalidateQueries({ queryKey: ['drawer-overview'] });
    },
    onError: (mutationError) => setStatus({ tone: 'error', message: (mutationError as Error).message })
  });

  const closeDrawer = useMutation({
    mutationFn: async () => {
      if (closeDrawerIssue) throw new Error(closeDrawerIssue);
      if (!openSession) throw new Error('لا توجد جلسة مفتوحة');
      return ensureOk<{
        differenceAmount?: number;
        expectedAmount?: number;
        closedAt?: string;
        correlationId?: string;
      }>(await window.daman.closeDrawer({ sessionId: openSession.id, closingAmount: closingAmountNumber, reason: reason.trim(), userId: actorUserId }));
    },
    onSuccess: async (result) => {
      const printResult = await window.daman.printDocument({
        kind: 'drawer-settlement',
        title: `تسوية درج ${openSession?.cashboxName || ''}`.trim(),
        payload: {
          cashboxName: openSession?.cashboxName || 'الخزنة',
          openingAmount: Number(openSession?.openingAmount ?? 0),
          expectedAmount: Number(result.expectedAmount ?? liveExpected),
          closingAmount: closingAmountNumber,
          differenceAmount: Number(result.differenceAmount ?? 0),
          openedAt: openSession?.openedAt,
          closedAt: result.closedAt || new Date().toISOString()
        }
      });
      const baseMessage = `تمت تسوية وإغلاق الجلسة. الفرق ${formatMoney(result.differenceAmount ?? 0)}.`;
      setStatus({ tone: printResult.ok ? 'success' : 'warning', message: printResult.ok ? baseMessage : `${baseMessage} لكن الطباعة فشلت: ${printResult.error}` });
      setClosingAmount('');
      setReason('');
      await queryClient.invalidateQueries({ queryKey: ['drawer-overview'] });
    },
    onError: (mutationError) => setStatus({ tone: 'error', message: (mutationError as Error).message })
  });

  return (
    <ModuleShell title="تسوية الدرج" subtitle="إغلاق الجلسات النقدية بتسوية فعلية مبنية على الدفتر المالي المركزي مع تتبع فرق العجز والزيادة.">
      <StatGrid items={[
        { label: 'جلسات مفتوحة', value: (data?.sessions ?? []).filter((row) => row.status === 'open').length },
        { label: 'إجمالي الجلسات', value: data?.sessions.length ?? 0 },
        { label: 'عدد التسويات', value: data?.reconciliations.length ?? 0 },
        { label: 'آخر فرق', value: formatMoney(data?.reconciliations[0]?.differenceAmount ?? data?.sessions[0]?.differenceAmount ?? 0) }
      ]} />

      {isError && <div className="mb-4"><AlertPanel tone="error">{(error as Error).message}</AlertPanel></div>}

      {openSession && data?.activeSessionBreakdown && (
        <BreakdownCard breakdown={data.activeSessionBreakdown} actualAmount={closingAmountNumber} />
      )}

      {openSession && (
        <div className="mb-4 rounded-2xl border border-slate-800 bg-slate-950 p-4 text-sm text-slate-300">
          <div>الجلسة المفتوحة: <span className="font-bold text-white">{openSession.cashboxName}</span></div>
          <div className="mt-1">افتتاحي: {formatMoney(openSession.openingAmount ?? 0)} · متوقع الآن: {formatMoney(liveExpected)}</div>
        </div>
      )}

      <div className="mb-5 grid gap-3 rounded-2xl border border-slate-800 bg-slate-950 p-4 md:grid-cols-5">
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={openingAmount} onChange={(e) => setOpeningAmount(e.target.value)} placeholder="رصيد افتتاحي" />
        <button onClick={() => openDrawer.mutate()} disabled={Boolean(openDrawerIssue) || openDrawer.isPending} className="rounded-xl bg-sky-600 px-4 py-2 font-bold text-white hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-60">{openDrawer.isPending ? 'جارٍ الفتح...' : 'فتح درج'}</button>
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={closingAmount} onChange={(e) => setClosingAmount(e.target.value)} placeholder="الرصيد الفعلي المعدود" />
        <input className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="سبب الفرق أو ملاحظة التسوية" />
        <button onClick={() => closeDrawer.mutate()} disabled={Boolean(closeDrawerIssue) || closeDrawer.isPending} className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60">{closeDrawer.isPending ? 'جارٍ الإغلاق...' : 'إغلاق وتسوية'}</button>
      </div>

      <div className="mb-4 grid gap-3 md:grid-cols-2">
        {openDrawerIssue && <AlertPanel tone="warning">{openDrawerIssue}</AlertPanel>}
        {closeDrawerIssue && <AlertPanel tone="warning">{closeDrawerIssue}</AlertPanel>}
      </div>

      {!closeDrawerIssue && openSession && closingAmount !== '' && (
        <div className="mb-4"><AlertPanel tone={liveDifference === 0 ? 'success' : liveDifference > 0 ? 'warning' : 'error'}>الفرق الحالي على العد: {formatMoney(liveDifference)}</AlertPanel></div>
      )}

      {status && <div className="mb-4"><AlertPanel tone={status.tone}>{status.message}</AlertPanel></div>}

      <div className="mb-5">
        <h3 className="mb-3 text-lg font-bold">الجلسات</h3>
        <TableShell headers={['الخزنة', 'الافتتاحي', 'المتوقع', 'الإغلاق', 'الفرق', 'الحالة']} emptyText="لا توجد جلسات" rows={(data?.sessions ?? []).map((row: DrawerSessionRow) => [row.cashboxName, formatMoney(row.openingAmount ?? 0), formatMoney(row.expectedAmount ?? 0), formatMoney(row.closingAmount ?? 0), formatMoney(row.differenceAmount ?? 0), row.status])} />
      </div>

      <div className="mb-5">
        <h3 className="mb-3 text-lg font-bold">آخر التسويات</h3>
        <TableShell headers={['الخزنة', 'المتوقع', 'الفعلي', 'الفرق', 'السبب', 'الحالة', 'المنفذ', 'التاريخ']} emptyText="لا توجد تسويات" rows={(data?.reconciliations ?? []).map((row: DrawerReconciliationRow) => [row.cashboxName, formatMoney(row.expectedAmount), formatMoney(row.actualAmount), formatMoney(row.differenceAmount), row.reason || '—', formatStatus(row.status), row.createdByName, formatDateTime(row.createdAt)])} />
      </div>

      <h3 className="mb-3 text-lg font-bold">حركات الدرج</h3>
      <TableShell headers={['الجلسة', 'النوع', 'القيمة', 'الملاحظة', 'التاريخ']} emptyText="لا توجد حركات" rows={(data?.movements ?? []).map((row) => [row.drawerSessionId, row.movementType, formatMoney(row.amount), row.note ?? '—', formatDateTime(row.createdAt)])} />
    </ModuleShell>
  );
}
