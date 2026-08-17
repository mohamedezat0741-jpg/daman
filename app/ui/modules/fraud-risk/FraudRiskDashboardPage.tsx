import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertPanel, ModuleShell, StatGrid, TableShell, formatDateTime } from '../common/ModuleShell';
import type { FraudFlagRow, FraudRiskDashboard, IntelligenceLogRow } from '@shared/types/ipc';

function ensureOk<T>(result: { ok: boolean; data?: T; error?: string }): T {
  if (!result.ok) throw new Error(result.error || 'فشل تنفيذ العملية');
  return result.data as T;
}

function severityLabel(value?: string | null) {
  if (value === 'critical') return 'حرج';
  if (value === 'high') return 'مرتفع';
  if (value === 'medium') return 'متوسط';
  if (value === 'low') return 'منخفض';
  return value || 'غير محدد';
}

function actionLabel(value?: string | null) {
  if (value === 'block') return 'منع';
  if (value === 'approval_required') return 'اعتماد مطلوب';
  if (value === 'review') return 'مراجعة';
  if (value === 'allow') return 'سماح';
  return value || '—';
}

function entityLabel(value?: string | null) {
  if (value === 'cashbox') return 'خزنة';
  if (value === 'cashbox_transaction') return 'حركة خزنة';
  if (value === 'cashbox_reconciliation') return 'تسوية خزنة';
  if (value === 'service_machine') return 'ماكينة خدمة';
  if (value === 'service_machine_reconciliation') return 'تسوية ماكينة';
  return value || '—';
}

function severityClass(value?: string | null) {
  if (value === 'critical') return 'border-red-500/50 bg-red-500/10 text-red-100';
  if (value === 'high') return 'border-orange-500/50 bg-orange-500/10 text-orange-100';
  if (value === 'medium') return 'border-amber-500/50 bg-amber-500/10 text-amber-100';
  return 'border-emerald-500/40 bg-emerald-500/10 text-emerald-100';
}

function actionClass(value?: string | null) {
  if (value === 'block') return 'border-red-500/60 bg-red-500/15 text-red-100';
  if (value === 'approval_required') return 'border-orange-500/60 bg-orange-500/15 text-orange-100';
  if (value === 'review') return 'border-amber-500/60 bg-amber-500/15 text-amber-100';
  return 'border-emerald-500/50 bg-emerald-500/10 text-emerald-100';
}

function riskClass(score?: number | null) {
  const value = Number(score ?? 0);
  if (value >= 90) return 'text-red-300';
  if (value >= 60) return 'text-orange-300';
  if (value >= 30) return 'text-amber-300';
  return 'text-emerald-300';
}

function parseMetadata(flag: FraudFlagRow) {
  if (!flag.metadataJson) return null;
  try {
    const parsed = JSON.parse(flag.metadataJson) as unknown;
    return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}


function parseReasons(row: IntelligenceLogRow) {
  const raw = (row as any).reasonsJson ?? (row as any).reasons;
  if (!raw) return '';
  try {
    const parsed = JSON.parse(String(raw));
    return Array.isArray(parsed) ? parsed.join(', ') : String(raw);
  } catch {
    return String(raw);
  }
}

function approvalStatusLabel(value?: string | null) {
  if (value === 'pending') return 'معلق';
  if (value === 'approved') return 'معتمد ينتظر Replay';
  if (value === 'rejected') return 'مرفوض';
  if (value === 'replayed') return 'تم التشغيل';
  return value || '—';
}

function FlagCard({ flag, onResolve, resolving }: { flag: FraudFlagRow; onResolve: (flag: FraudFlagRow) => void; resolving: boolean }) {
  const metadata = parseMetadata(flag);
  return (
    <div className={`rounded-2xl border p-4 ${severityClass(flag.severity)}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-current/30 px-2 py-0.5 text-xs">{severityLabel(flag.severity)}</span>
            <span className={`rounded-full border px-2 py-0.5 text-xs ${actionClass(flag.enforcementAction)}`}>{actionLabel(flag.enforcementAction)}</span>
            <span className={`text-xs font-semibold ${riskClass(flag.riskScore)}`}>Risk {flag.riskScore ?? '—'}</span>
          </div>
          <div className="mt-2 font-semibold text-slate-50">{flag.title}</div>
          <div className="mt-1 text-sm text-slate-300">{flag.details || 'لا توجد تفاصيل إضافية.'}</div>
          <div className="mt-2 text-xs text-slate-400">{entityLabel(flag.entityType)} · {flag.entityId} · {formatDateTime(flag.createdAt)}</div>
        </div>
        {flag.status === 'open' ? (
          <button disabled={resolving} onClick={() => onResolve(flag)} className="rounded-xl border border-slate-700 px-3 py-2 text-xs text-slate-100 hover:bg-slate-800 disabled:opacity-50">إغلاق المؤشر</button>
        ) : <span className="text-xs text-slate-400">مغلق</span>}
      </div>
      {metadata ? <div className="mt-3 rounded-xl bg-slate-950/50 p-3 text-xs text-slate-300">{Object.entries(metadata).slice(0, 6).map(([key, value]) => <div key={key} className="flex justify-between gap-3 border-b border-slate-800/50 py-1 last:border-0"><span className="text-slate-500">{key}</span><span className="truncate text-left">{String(value ?? '—')}</span></div>)}</div> : null}
    </div>
  );
}

export function FraudRiskDashboardPage() {
  const queryClient = useQueryClient();
  const [days, setDays] = useState(30);
  const [status, setStatus] = useState('open');
  const [entityType, setEntityType] = useState('all');
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const filters = useMemo(() => ({ days, status, entityType }), [days, status, entityType]);
  const { data, isLoading, error } = useQuery({
    queryKey: ['fraud-risk-dashboard', filters],
    queryFn: async () => ensureOk<FraudRiskDashboard>(await window.daman.getFraudRiskDashboard(filters))
  });

  const approvals = useQuery({
    queryKey: ['intelligence-approvals'],
    queryFn: async () => ensureOk<IntelligenceLogRow[]>(await window.daman.listIntelligenceLogs({ limit: 80, approvalStatus: 'pending' }))
  });

  const approvedForReplay = useQuery({
    queryKey: ['intelligence-approved-replay'],
    queryFn: async () => ensureOk<IntelligenceLogRow[]>(await window.daman.listIntelligenceLogs({ limit: 80, approvalStatus: 'approved' }))
  });

  const resolveMutation = useMutation({
    mutationFn: async (input: { flagId: string; resolutionNote: string }) => ensureOk(await window.daman.resolveFraudFlag(input)),
    onSuccess: async () => {
      setMessage({ tone: 'success', text: 'تم إغلاق مؤشر الخطر وتحديث التقارير.' });
      await queryClient.invalidateQueries({ queryKey: ['fraud-risk-dashboard'] });
    },
    onError: (err) => setMessage({ tone: 'error', text: err instanceof Error ? err.message : 'فشل إغلاق مؤشر الخطر' })
  });

  const approveIntelligenceMutation = useMutation({
    mutationFn: async (logId: string) => ensureOk(await window.daman.approveIntelligenceLog({ logId })),
    onSuccess: async () => {
      setMessage({ tone: 'success', text: 'تم اعتماد الطلب. نفّذ Replay من قائمة الاعتمادات المعتمدة.' });
      await queryClient.invalidateQueries({ queryKey: ['intelligence-approvals'] });
      await queryClient.invalidateQueries({ queryKey: ['intelligence-approved-replay'] });
      await queryClient.invalidateQueries({ queryKey: ['fraud-risk-dashboard'] });
    },
    onError: (err) => setMessage({ tone: 'error', text: err instanceof Error ? err.message : 'فشل اعتماد الطلب' })
  });

  const rejectIntelligenceMutation = useMutation({
    mutationFn: async (logId: string) => ensureOk(await window.daman.rejectIntelligenceLog({ logId })),
    onSuccess: async () => {
      setMessage({ tone: 'success', text: 'تم رفض طلب الاعتماد.' });
      await queryClient.invalidateQueries({ queryKey: ['intelligence-approvals'] });
      await queryClient.invalidateQueries({ queryKey: ['fraud-risk-dashboard'] });
    },
    onError: (err) => setMessage({ tone: 'error', text: err instanceof Error ? err.message : 'فشل رفض الطلب' })
  });

  const replayMutation = useMutation({
    mutationFn: async (logId: string) => ensureOk(await window.daman.replayApprovedIntelligenceAction({ logId })),
    onSuccess: async () => {
      setMessage({ tone: 'success', text: 'تم تشغيل Replay بأمان وتطبيق العملية بعد الاعتماد.' });
      await queryClient.invalidateQueries({ queryKey: ['intelligence-approved-replay'] });
      await queryClient.invalidateQueries({ queryKey: ['fraud-risk-dashboard'] });
    },
    onError: (err) => setMessage({ tone: 'error', text: err instanceof Error ? err.message : 'فشل تشغيل Replay' })
  });

  const summary = data?.summary;
  const cards = [
    { label: 'Risk Score مباشر', value: summary ? `${summary.liveRiskScore}/100` : '—' },
    { label: 'الإجراء الحالي', value: summary ? actionLabel(summary.enforcementAction) : '—' },
    { label: 'مؤشرات مفتوحة', value: summary?.open ?? 0 },
    { label: 'حرجة / مرتفعة', value: summary ? `${summary.critical} / ${summary.high}` : '—' },
    { label: 'إجمالي الفترة', value: summary?.total ?? 0 },
    { label: 'متوسط الخطر', value: summary?.avgRiskScore ?? 0 }
  ];

  const handleResolve = (flag: FraudFlagRow) => {
    const defaultNote = `تمت المراجعة وإغلاق المؤشر من لوحة المخاطر: ${flag.title || flag.ruleKey || flag.id}`;
    resolveMutation.mutate({ flagId: flag.id, resolutionNote: defaultNote });
  };

  return (
    <ModuleShell title="Dashboard المخاطر والاحتيال" subtitle="مركز مراقبة المخاطر: Risk Score، مؤشرات مفتوحة، قواعد متكررة، وكيانات عالية الخطورة عبر الخزن وماكينات الدفع.">
      <div className="space-y-5">
        {message ? <AlertPanel tone={message.tone}>{message.text}</AlertPanel> : null}
        {error ? <AlertPanel tone="error">{error instanceof Error ? error.message : 'تعذر تحميل لوحة المخاطر'}</AlertPanel> : null}

        <div className="grid gap-3 rounded-2xl border border-slate-800 bg-slate-950/40 p-4 md:grid-cols-4">
          <label className="text-sm text-slate-300">الفترة
            <select value={days} onChange={(event) => setDays(Number(event.target.value))} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100">
              <option value={7}>آخر 7 أيام</option>
              <option value={30}>آخر 30 يوم</option>
              <option value={90}>آخر 90 يوم</option>
              <option value={365}>آخر سنة</option>
            </select>
          </label>
          <label className="text-sm text-slate-300">الحالة
            <select value={status} onChange={(event) => setStatus(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100">
              <option value="open">مفتوحة فقط</option>
              <option value="resolved">مغلقة فقط</option>
              <option value="all">الكل</option>
            </select>
          </label>
          <label className="text-sm text-slate-300">الكيان
            <select value={entityType} onChange={(event) => setEntityType(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100">
              <option value="all">كل الكيانات</option>
              <option value="cashbox">الخزن</option>
              <option value="cashbox_transaction">حركات الخزن</option>
              <option value="cashbox_reconciliation">تسويات الخزن</option>
              <option value="service_machine">ماكينات الدفع</option>
              <option value="service_machine_reconciliation">تسويات الماكينات</option>
            </select>
          </label>
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-3 text-xs text-slate-400">البيانات من: {data?.filters.since ? formatDateTime(data.filters.since) : '—'}<br />الحالة: {isLoading ? 'تحميل...' : 'محدثة'}</div>
        </div>

        <StatGrid items={cards} />

        <div className={`rounded-2xl border p-4 ${actionClass(summary?.enforcementAction)}`}>
          <div className="text-sm font-semibold">قرار النظام الحالي: {actionLabel(summary?.enforcementAction)}</div>
          <div className="mt-1 text-sm text-slate-300">لو وصل الخطر إلى منع أو اعتماد مطلوب، أي اعتماد مالي حساس يجب أن يمر بالمراجعة بدل التنفيذ المباشر.</div>
        </div>

        <div className="grid gap-4 xl:grid-cols-2">
          <TableShell headers={['الخطورة', 'العدد', 'متوسط الخطر']} emptyText="لا توجد مؤشرات" rows={(data?.severityBuckets ?? []).map((row) => [severityLabel(row.severity), row.count, row.avgRiskScore ? Math.round(row.avgRiskScore) : '—'])} />
          <TableShell headers={['الإجراء', 'العدد']} emptyText="لا توجد إجراءات" rows={(data?.actionBuckets ?? []).map((row) => [actionLabel(row.action), row.count])} />
        </div>

        <div className="grid gap-4 xl:grid-cols-2">
          <TableShell headers={['الكيان', 'المؤشرات', 'مفتوحة', 'أعلى Risk']} emptyText="لا توجد كيانات" rows={(data?.entityBuckets ?? []).map((row) => [entityLabel(row.entityType), row.count, row.openCount ?? 0, row.maxRiskScore ?? 0])} />
          <TableShell headers={['القاعدة', 'الخطورة', 'العدد', 'Risk']} emptyText="لا توجد قواعد" rows={(data?.ruleBuckets ?? []).map((row) => [row.title || row.ruleKey || '—', severityLabel(row.severity), row.count, row.maxRiskScore ?? 0])} />
        </div>

        <TableShell headers={['اليوم', 'الإجمالي', 'عالي الخطورة', 'مفتوح']} emptyText="لا توجد حركة مخاطر خلال الفترة" rows={(data?.trend ?? []).map((row) => [row.day, row.total, row.highRisk, row.openCount])} />

        <TableShell headers={['الكيان', 'المعرف', 'المؤشرات', 'المفتوحة', 'Risk', 'القواعد']} emptyText="لا توجد كيانات عالية الخطورة" rows={(data?.topRiskEntities ?? []).map((row) => [entityLabel(row.entityType), row.entityId, row.flagsCount, row.openCount, row.maxRiskScore, row.rules || '—'])} />


        <section className="rounded-2xl border border-orange-500/30 bg-orange-500/5 p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold text-orange-100">Approval Queue للعمليات الممنوعة قبل التنفيذ</h3>
              <p className="mt-1 text-sm text-slate-400">أي عملية وصلت approval_required لا تُنفذ من الشاشة الأصلية. القرار هنا ثم Replay منفصل.</p>
            </div>
            <span className="text-xs text-slate-400">معلق: {approvals.data?.length ?? 0} / جاهز Replay: {approvedForReplay.data?.length ?? 0}</span>
          </div>
          <div className="grid gap-3 xl:grid-cols-2">
            {(approvals.data ?? []).map((row) => <div key={row.id} className="rounded-2xl border border-orange-500/30 bg-slate-950 p-4 text-sm">
              <div className="flex items-center justify-between gap-3">
                <div className="font-bold text-orange-100">{entityLabel(row.entityType)} · Risk {row.riskScore}</div>
                <span className="rounded-full border border-orange-500/40 px-2 py-0.5 text-xs text-orange-100">{approvalStatusLabel(row.approvalStatus)}</span>
              </div>
              <div className="mt-2 text-xs text-slate-400">{row.eventType} · {row.entityId || '—'} · {formatDateTime(row.createdAt)}</div>
              <div className="mt-2 text-xs text-slate-300">{parseReasons(row) || 'لا توجد أسباب مفصلة.'}</div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button disabled={approveIntelligenceMutation.isPending} onClick={() => approveIntelligenceMutation.mutate(row.id)} className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">اعتماد</button>
                <button disabled={rejectIntelligenceMutation.isPending} onClick={() => rejectIntelligenceMutation.mutate(row.id)} className="rounded-xl bg-rose-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">رفض</button>
              </div>
            </div>)}
            {(approvedForReplay.data ?? []).map((row) => <div key={row.id} className="rounded-2xl border border-emerald-500/30 bg-slate-950 p-4 text-sm">
              <div className="flex items-center justify-between gap-3">
                <div className="font-bold text-emerald-100">جاهز Replay · Risk {row.riskScore}</div>
                <span className="rounded-full border border-emerald-500/40 px-2 py-0.5 text-xs text-emerald-100">{approvalStatusLabel(row.approvalStatus)}</span>
              </div>
              <div className="mt-2 text-xs text-slate-400">{row.eventType} · {row.entityId || '—'} · {formatDateTime(row.createdAt)}</div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button disabled={replayMutation.isPending} onClick={() => replayMutation.mutate(row.id)} className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">تشغيل Replay</button>
              </div>
            </div>)}
          </div>
          {!approvals.data?.length && !approvedForReplay.data?.length ? <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-4 text-sm text-emerald-100">لا توجد طلبات اعتماد Intelligence حالياً.</div> : null}
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-950/30 p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h3 className="text-lg font-semibold">أحدث مؤشرات المخاطر</h3>
            <span className="text-xs text-slate-400">{data?.recentFlags.length ?? 0} مؤشر</span>
          </div>
          <div className="grid gap-3 xl:grid-cols-2">
            {(data?.recentFlags ?? []).map((flag) => <FlagCard key={flag.id} flag={flag} onResolve={handleResolve} resolving={resolveMutation.isPending} />)}
          </div>
          {!data?.recentFlags?.length ? <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-4 text-sm text-emerald-100">لا توجد مؤشرات ضمن الفلاتر الحالية.</div> : null}
        </section>
      </div>
    </ModuleShell>
  );
}
